import { NextResponse } from "next/server";
import { Connection, PublicKey, Transaction, SystemProgram } from "@solana/web3.js";
import { sendAndPoll } from "@/lib/solana/confirm";
import {
  createAssociatedTokenAccountInstruction, createMintToInstruction, getAccount,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { authorizeWallet, guestAllowance, type AuthBody } from "@/lib/server/auth";
import { treasury } from "@/lib/server/postPrice";
import { SOLANA } from "@/lib/solana/program";

/**
 * The opening gift on Solana: devnet SOL for fees and the stake token to trade with.
 *
 * The address in the body proves nothing on its own, so the caller must show they control it — a
 * Privy account that owns it, or a guest's signature (see lib/server/auth) — before anything is sent.
 * A wallet that already holds the gift is told so rather than topped up again.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GIFT_UNITS = BigInt(process.env.SOLANA_GIFT_UNITS ?? 5_000_000);   // 5.00
const LAMPORTS = Number(process.env.SOLANA_GIFT_LAMPORTS ?? 20_000_000); // 0.02 SOL, enough for rent and fees
const GUEST_FUNDS_PER_HOUR = 12;
/** A wallet is topped up only below this, so a trader who has played a few windows is left alone. */
const REFILL_BELOW_UNITS = 1_000_000n; // 1.00

export async function POST(req: Request) {
  const payer = treasury();
  if (!payer) return NextResponse.json({ error: "Solana funding is not configured." }, { status: 503 });

  let body: AuthBody;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad request." }, { status: 400 }); }

  const auth = await authorizeWallet(body, "fund");
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const who = new PublicKey(auth.address);
  const connection = new Connection(SOLANA.rpc, "confirmed");
  const ata = getAssociatedTokenAddressSync(SOLANA.mint, who, true);

  // Tokens and SOL are topped up independently. A trader who still holds tokens can have spent their
  // SOL on rent (the first stake in each market pays for its accounts), and then every stake fails;
  // checking tokens alone used to answer "already funded" to exactly that wallet.
  const [held, sol] = await Promise.all([
    getAccount(connection, ata).then((a) => a.amount).catch(() => null), // null: no token account yet
    connection.getBalance(who).catch(() => null),
  ]);
  // The RPC could not say what the wallet holds: answer that, so the browser retries.
  if (sol === null) return NextResponse.json({ error: "Solana is busy. Retrying shortly." }, { status: 502 });
  const needSol = sol < LAMPORTS / 2;
  const needTokens = held === null || held < REFILL_BELOW_UNITS;
  if (!needSol && !needTokens) {
    return NextResponse.json({ ok: true, already: true, balance: (held ?? 0n).toString() });
  }
  // Counted only when the treasury is about to pay: a funded guest asks again on every page load,
  // and those requests must not use up the allowance.
  if (auth.kind === "guest" && !guestAllowance(req, "fund", GUEST_FUNDS_PER_HOUR)) {
    return NextResponse.json({ error: "Too many new guest wallets from here. Sign up instead, or try again later." }, { status: 429 });
  }

  const tx = new Transaction();
  if (needSol) tx.add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: who, lamports: LAMPORTS }));
  if (held === null) tx.add(createAssociatedTokenAccountInstruction(payer.publicKey, ata, who, SOLANA.mint));
  if (needTokens) tx.add(createMintToInstruction(SOLANA.mint, ata, payer.publicKey, GIFT_UNITS));

  try {
    const signature = await sendAndPoll(connection, tx, [payer]);
    return NextResponse.json({
      ok: true,
      signature,
      units: needTokens ? GIFT_UNITS.toString() : undefined,
      lamports: needSol ? LAMPORTS : undefined,
    });
  } catch (e) {
    console.error("[tick] funding failed:", e);
    return NextResponse.json({ error: (e as Error).message.split("\n")[0].slice(0, 160) }, { status: 502 });
  }
}
