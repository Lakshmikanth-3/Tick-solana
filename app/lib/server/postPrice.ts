import { Connection, Keypair, type Transaction } from "@solana/web3.js";
import { confirmByPolling } from "@/lib/solana/confirm";
import { createRequire } from "node:module";
import { SOLANA } from "@/lib/solana/program";
import { fetchPriceUpdate, fetchUpdateAt } from "@/lib/pyth";

/**
 * Posts a signed Pyth price on Solana and returns the account it lives in.
 *
 * Devnet's sponsored feed accounts are maintained by whoever volunteers, and they stop: BTC/USD has
 * sat frozen for twenty minutes at a time, and SOL/USD went stale for ~28 minutes while this was
 * being tested. The program refuses anything older than ten seconds, correctly, so a market on a
 * quiet feed is unusable until someone posts a price.
 *
 * Posting is safe for a server to do. The receiver program verifies the Wormhole signatures itself,
 * so what is being paid for is the post and the choice of moment, not trust in the number; the
 * account it writes is an ordinary PriceUpdateV2 that the Tick program checks exactly as it checks a
 * sponsored one, including that it is `Full` verified.
 *
 * `at` picks which price: omitted, the latest (what a stake needs); given, the price at that second
 * (what a settlement needs, so it still works however late the settler runs).
 */

type Signable = { partialSign?: (k: Keypair) => void; sign?: (k: Keypair[]) => void };

/** Signs whichever transaction shape the SDK hands over, legacy or versioned. */
function signWith(payer: Keypair, tx: unknown) {
  const t = tx as Signable;
  if (typeof t.partialSign === "function") t.partialSign(payer);
  else if (typeof t.sign === "function") t.sign([payer]);
  else throw new Error("Unsignable transaction from the Pyth receiver.");
}

/** The server's own keypair, which pays for posts and settles. Never returned to a browser. */
export function treasury(): Keypair | null {
  const raw = process.env.SOLANA_TREASURY_SK?.trim();
  if (!raw) return null;
  const bytes = raw.startsWith("[") ? Uint8Array.from(JSON.parse(raw)) : Uint8Array.from(Buffer.from(raw, "base64"));
  return Keypair.fromSecretKey(bytes);
}

export async function postPriceUpdate(
  payer: Keypair,
  feedIdHex: string,
  at?: number,
): Promise<{ priceAccount: string; signatures: string[]; publishTime?: number }> {
  const feedId = feedIdHex.replace(/^0x/, "");

  // The app's own Hermes client, so this uses the same bearer token and the same host failover as
  // every other price read, and the key never leaves the server.
  const update = at === undefined
    ? await fetchPriceUpdate([`0x${feedId}`])
    : await fetchUpdateAt(`0x${feedId}`, at);
  if (!update.updateData.length) throw new Error("Hermes returned no update.");
  // Hermes gives hex; the receiver wants base64.
  const data = update.updateData.map((hex) => Buffer.from(hex.replace(/^0x/, ""), "hex").toString("base64"));

  // Loaded through CommonJS on purpose. The receiver's ESM build reaches jito-ts, whose own imports
  // have no file extensions, which Node's ESM resolver refuses; the CJS resolver handles them.
  // Nothing here runs in the browser, so this costs nothing.
  const require = createRequire(import.meta.url);
  const { PythSolanaReceiver } = require("@pythnetwork/pyth-solana-receiver") as typeof import("@pythnetwork/pyth-solana-receiver");

  const connection = new Connection(SOLANA.rpc, "confirmed");
  // The receiver only needs something that can sign; Anchor's Wallet class is not exported
  // consistently across its ESM and CJS builds, and this is the whole of what it does.
  const signAny = (tx: unknown) => signWith(payer, tx);
  const wallet = {
    publicKey: payer.publicKey,
    payer,
    // The SDK carries its own copy of web3.js, so `instanceof VersionedTransaction` is false for its
    // transactions even when they are exactly that. Ask the object what it can do instead.
    signTransaction: async <T>(tx: T) => { signAny(tx); return tx; },
    signAllTransactions: async <T>(txs: T[]) => { txs.forEach(signAny); return txs; },
  };
  const receiver = new PythSolanaReceiver({ connection, wallet: wallet as never });

  // closeUpdateAccounts keeps the rent: the account only has to live long enough to be read.
  const builder = receiver.newTransactionBuilder({ closeUpdateAccounts: false });
  await builder.addPostPriceUpdates(data);

  const priceAccount = builder.getPriceUpdateAccount(`0x${feedId}`).toBase58();
  // Legacy, not versioned: the SDK's own send path sets feePayer and recentBlockhash directly and
  // calls partialSign, which only a legacy transaction has.
  const txs = await builder.buildLegacyTransactions({ computeUnitPriceMicroLamports: 50_000 });
  // Sent in order, each confirmed by polling: the SDK's own sender waits on a websocket, which adds
  // seconds that a thirty second market does not have.
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const signatures: string[] = [];
  for (const { tx, signers } of txs) {
    const t = tx as unknown as Transaction;
    t.feePayer = payer.publicKey;
    t.recentBlockhash = blockhash;
    if (signers?.length) t.partialSign(...(signers as unknown as Keypair[]));
    t.partialSign(payer);
    const signature = await connection.sendRawTransaction(t.serialize(), { preflightCommitment: "confirmed" });
    await confirmByPolling(connection, signature);
    signatures.push(signature);
  }

  return { priceAccount, signatures, publishTime: "publishTime" in update ? update.publishTime : undefined };
}
