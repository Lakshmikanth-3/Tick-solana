import { NextResponse } from "next/server";
import { Connection, PublicKey, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createMintToInstruction, getAccount, getAssociatedTokenAddressSync, createAssociatedTokenAccountInstruction } from "@solana/spl-token";
import { confirmByPolling } from "@/lib/solana/confirm";
import { authorizeWallet, guestAllowance, type AuthBody } from "@/lib/server/auth";
import { postPriceUpdate, treasury } from "@/lib/server/postPrice";
import { SOLANA, RULES, stakeIx, readMarket, readPosition, hexBytes, type Terms } from "@/lib/solana/program";

/**
 * Demo liquidity: the server's wallet takes the empty side of a lone stake.
 *
 * A parimutuel market with one side empty voids and refunds, which is correct and also means someone
 * trying Tick on their own can never see it pay. So when a trader stakes into a market nobody has
 * taken the other side of, they can ask the server's wallet to take it, with a matching stake capped
 * at MAX_UNITS. From then on it is an ordinary two-sided market: the price decides, and the server's
 * wallet wins or loses like anyone.
 *
 * This is disclosed, not hidden: the UI says when it happens, the README describes it, and the
 * wallet is labelled "demo liquidity" on the leaderboard and on every page that shows it.
 *
 * Guard rails, because this spends the treasury on a stranger's request:
 *  - the caller must prove they hold the wallet (lib/server/auth);
 *  - they must already have a stake in this exact market, at least the minimum;
 *  - the other side must be empty, so this only ever turns a void into a market, once;
 *  - there must be time left to post a price and land the stake before the close.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_UNITS = BigInt(process.env.SOLANA_COUNTER_MAX_UNITS ?? 2_000_000); // 2.00
const MIN_SECONDS_LEFT = 6;
const GUEST_COUNTERS_PER_HOUR = 30;

interface Body extends AuthBody {
  terms?: { feedId?: string; strike?: string; expo?: number; closesAt?: number };
}

export async function POST(req: Request) {
  const payer = treasury();
  if (!payer) return NextResponse.json({ error: "Demo liquidity is not configured." }, { status: 503 });

  let body: Body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad request." }, { status: 400 }); }

  const auth = await authorizeWallet(body, "counter");
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (auth.kind === "guest" && !guestAllowance(req, "counter", GUEST_COUNTERS_PER_HOUR)) {
    return NextResponse.json({ error: "Demo liquidity is rate limited for guests. Try again later." }, { status: 429 });
  }

  const t = body.terms;
  const feedHex = t?.feedId?.replace(/^0x/, "");
  if (!feedHex || !/^[0-9a-f]{64}$/i.test(feedHex) || !t?.strike || !/^-?\d+$/.test(t.strike) || typeof t.expo !== "number" || typeof t.closesAt !== "number") {
    return NextResponse.json({ error: "Missing market terms." }, { status: 400 });
  }
  const terms: Terms = { feedId: hexBytes(feedHex), strike: BigInt(t.strike), expo: t.expo, closesAt: BigInt(t.closesAt) };

  const now = Math.floor(Date.now() / 1000);
  if (t.closesAt - now < MIN_SECONDS_LEFT) {
    return NextResponse.json({ ok: false, error: "Too close to the close for anyone to take the other side. If nobody does, the stake is refunded." });
  }

  const connection = new Connection(SOLANA.rpc, "confirmed");
  const [market, mine] = await Promise.all([
    readMarket(connection, terms).catch(() => null),
    readPosition(connection, terms, new PublicKey(auth.address)).catch(() => null),
  ]);
  if (!market || !mine) return NextResponse.json({ ok: false, error: "Stake first: there is no position of yours in that market." }, { status: 400 });
  if (market.settled) return NextResponse.json({ ok: false, error: "That market has already settled." });

  // Which side is empty, and what the caller has on the other one.
  let takeAbove: boolean;
  let theirs: bigint;
  if (market.poolBelow === 0n && mine.above >= RULES.minStakeUnits) { takeAbove = false; theirs = mine.above; }
  else if (market.poolAbove === 0n && mine.below >= RULES.minStakeUnits) { takeAbove = true; theirs = mine.below; }
  else return NextResponse.json({ ok: true, needed: false });

  const amount = theirs < MAX_UNITS ? theirs : MAX_UNITS;

  try {
    // The server's wallet needs stake tokens to stake with. It is the mint authority on devnet, so it
    // tops itself up rather than failing the first time it runs dry.
    const ata = getAssociatedTokenAddressSync(SOLANA.mint, payer.publicKey, true);
    const prep = new Transaction();
    let held = 0n;
    try { held = (await getAccount(connection, ata)).amount; } catch {
      prep.add(createAssociatedTokenAccountInstruction(payer.publicKey, ata, payer.publicKey, SOLANA.mint));
    }
    if (held < amount) prep.add(createMintToInstruction(SOLANA.mint, ata, payer.publicKey, 1_000_000_000n));
    if (prep.instructions.length) await sendAndConfirmTransaction(connection, prep, [payer], { commitment: "confirmed" });

    // A fresh price, because the stake is refused against one older than the margin.
    const { priceAccount } = await postPriceUpdate(payer, feedHex);
    if (Math.floor(Date.now() / 1000) >= t.closesAt - 1) {
      return NextResponse.json({ ok: false, error: "The window closed while the price was being posted. If nobody took the other side, the stake is refunded." });
    }

    const tx = new Transaction().add(stakeIx(payer.publicKey, terms, takeAbove, amount, new PublicKey(priceAccount)));
    const signature = await connection.sendTransaction(tx, [payer], { preflightCommitment: "confirmed" });
    await confirmByPolling(connection, signature);
    return NextResponse.json({ ok: true, needed: true, took: takeAbove ? "ABOVE" : "BELOW", amount: Number(amount) / 1e6, signature });
  } catch (e) {
    console.error("[tick] demo liquidity failed:", e);
    return NextResponse.json({ ok: false, error: (e as Error).message.split("\n")[0].slice(0, 160) }, { status: 502 });
  }
}
