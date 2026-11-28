/**
 * End to end against a DEPLOYED Tick: two fresh wallets take opposite sides of one window, the
 * deployed settler resolves it, and the winner claims.
 *
 *   npx tsx scripts/e2e-live.ts            # https://tick-solana.vercel.app
 *   E2E_APP=http://localhost:3000 npx tsx scripts/e2e-live.ts
 *
 * It drives the same server routes the terminal uses — /api/price/live, /api/solana/price and
 * /api/solana/settle — and the same instruction builders the browser uses (lib/solana/program), so
 * what it proves is that the deployed site and the program agree. What it does NOT cover is the
 * browser itself: login, the Privy wallet, rendering.
 *
 * Needs SOLANA_TREASURY_SK and NEXT_PUBLIC_SOLANA_MINT in .env.local. The treasury is the mint
 * authority, so the two throwaway wallets are funded from it. Devnet only; nothing here has value.
 */
import { Connection, Keypair, LAMPORTS_PER_SOL, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { getAccount, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { readFileSync } from "node:fs";
import { ed25519 } from "@noble/curves/ed25519";
import { guestMessage } from "../lib/guestMessage.js";

// Env must be in place BEFORE lib/solana/program is evaluated: it reads the mint at import time.
for (const line of (() => { try { return readFileSync(".env.local", "utf8").split("\n"); } catch { return []; } })()) {
  const t = line.trim();
  if (!t || t.startsWith("#") || !t.includes("=")) continue;
  const i = t.indexOf("=");
  const k = t.slice(0, i).trim();
  if (!process.env[k]) process.env[k] = t.slice(i + 1).trim();
}

const APP = (process.env.E2E_APP ?? "https://tick-solana.vercel.app").replace(/\/$/, "");
const SOL_USD = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
const STAKE = 1_000_000n; // 1.00
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const tok = (n: bigint) => (Number(n) / 1e6).toFixed(2);

async function post(path: string, body: unknown) {
  const res = await fetch(APP + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

async function main() {
  const P = await import("../lib/solana/program.js");
  const { SOLANA, RULES, stakeIx, claimIx, readMarket, readPrice, marketPda, hexBytes, tokenAccount, payout } = P;

  const raw = process.env.SOLANA_TREASURY_SK?.trim();
  if (!raw) throw new Error("SOLANA_TREASURY_SK is not set in .env.local");
  const treasury = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
  const c = new Connection(SOLANA.rpc, "confirmed");
  const feedId = hexBytes(SOL_USD);

  log("app      ", APP);
  log("program  ", SOLANA.programId.toBase58());
  log("mint     ", SOLANA.mint.toBase58());
  log("treasury ", treasury.publicKey.toBase58(), (await c.getBalance(treasury.publicKey)) / LAMPORTS_PER_SOL, "SOL");

  // ---- two throwaway traders, funded from the treasury
  const above = Keypair.generate(), below = Keypair.generate();
  const fund = new Transaction();
  for (const k of [above, below]) {
    fund.add(SystemProgram.transfer({ fromPubkey: treasury.publicKey, toPubkey: k.publicKey, lamports: 0.04 * LAMPORTS_PER_SOL }));
  }
  await sendAndConfirmTransaction(c, fund, [treasury], { commitment: "confirmed" });
  for (const k of [above, below]) {
    const ata = await getOrCreateAssociatedTokenAccount(c, treasury, SOLANA.mint, k.publicKey);
    await mintTo(c, treasury, SOLANA.mint, ata.address, treasury, 5_000_000n);
  }
  log("funded two wallets with 0.04 SOL and 5.00 tokens each");

  // ---- the window: an on-grid close far enough out to post prices and send two stakes
  const now0 = Math.floor(Date.now() / 1000);
  let closesAt = (Math.floor(now0 / 30) + 1) * 30;
  while (closesAt - now0 < 50) closesAt += 30;

  // The strike is just the current price: the program accepts any strike, and /api/strike prices a
  // window from its OPEN instant, which for a window this far out has not happened yet.
  const live = await fetch(`${APP}/api/price/live?ids=0x${SOL_USD}`).then((r) => r.json()) as { prices?: { price: string; expo: number }[] };
  const px = live.prices?.[0];
  if (!px) throw new Error("no live SOL/USD price from the site");
  const terms = { feedId, strike: BigInt(px.price), expo: px.expo, closesAt: BigInt(closesAt) };
  const market = marketPda(terms);
  log("market   ", market.toBase58(), "strike", Number(px.price) * 10 ** px.expo, "closes in", closesAt - now0, "s");

  // ---- stakes. The sponsored SOL/USD account is stale on devnet, so this follows the UI's rule:
  // read the posted price, and if it is past the program's margin, post a fresh one first.
  async function stake(who: Keypair, isAbove: boolean) {
    const posted = await readPrice(c, feedId).catch(() => null);
    const age = posted ? Math.floor(Date.now() / 1000) - posted.publishTime : Infinity;
    let priceUpdate;
    if (age > RULES.acceptMarginSeconds - 4) {
      log(`  sponsored SOL/USD price is ${Number.isFinite(age) ? age + "s" : "missing"} old -> POST /api/solana/price`);
      const t0 = Date.now();
      // Price posting needs proof of a wallet: the staking wallet signs the same message a guest does.
      const address = who.publicKey.toBase58();
      const message = guestMessage("price", address, Math.floor(Date.now() / 1000));
      const signature = Buffer.from(ed25519.sign(new TextEncoder().encode(message), who.secretKey.slice(0, 32))).toString("base64");
      const r = await post("/api/solana/price", { address, guest: { message, signature }, feedId: SOL_USD });
      if (r.status !== 200 || !r.json.priceAccount) throw new Error(`price post failed: ${r.status} ${JSON.stringify(r.json)}`);
      log(`  posted in ${((Date.now() - t0) / 1000).toFixed(1)}s ->`, r.json.priceAccount);
      priceUpdate = new (await import("@solana/web3.js")).PublicKey(r.json.priceAccount as string);
    } else {
      log(`  sponsored price is fresh (${age}s)`);
    }
    const tx = new Transaction().add(stakeIx(who.publicKey, terms, isAbove, STAKE, priceUpdate));
    const sig = await sendAndConfirmTransaction(c, tx, [who], { commitment: "confirmed" });
    log(`  ${isAbove ? "ABOVE" : "BELOW"} staked 1.00 ->`, SOLANA.explorer("tx", sig));
    return sig;
  }
  log("staking ABOVE");
  await stake(above, true);
  log("staking BELOW");
  await stake(below, false);

  const m1 = await readMarket(c, terms);
  log("pools    ", "above", tok(m1!.poolAbove), "below", tok(m1!.poolBelow));

  // ---- wait out the window, then the deployed settler. Its own grace period is 3s.
  const waitS = closesAt + 13 - Math.floor(Date.now() / 1000);
  log(`waiting ${Math.max(0, waitS)}s for the window to close and the settler's grace period`);
  while (Math.floor(Date.now() / 1000) < closesAt + 13) await sleep(1000);

  const body = { feedId: SOL_USD, strike: terms.strike.toString(), expo: terms.expo, closesAt };
  const t0 = Date.now();
  const s = await post("/api/solana/settle", body);
  log(`POST /api/solana/settle -> ${s.status} in ${((Date.now() - t0) / 1000).toFixed(1)}s`, JSON.stringify(s.json));
  if (s.status !== 200 || !s.json.ok) throw new Error("the deployed settler did not settle the market");

  const m2 = await readMarket(c, terms);
  log("settled  ", m2!.settled, "| void", m2!.void, "| above won", m2!.aboveWon, "| settle price", Number(m2!.settlePrice) * 10 ** px.expo);
  if (!m2!.settled) throw new Error("market is not settled on chain");
  if (m2!.void) throw new Error("market voided although both sides had stakes");

  // ---- the winner claims, and the payout is exactly what the program's arithmetic says
  const winner = m2!.aboveWon ? above : below;
  const expected = payout(m2!, m2!.aboveWon, STAKE);
  const before = (await getAccount(c, tokenAccount(winner.publicKey))).amount;
  const claim = await sendAndConfirmTransaction(c, new Transaction().add(claimIx(winner.publicKey, terms)), [winner], { commitment: "confirmed" });
  const after = (await getAccount(c, tokenAccount(winner.publicKey))).amount;
  log(`${m2!.aboveWon ? "ABOVE" : "BELOW"} won; claimed ->`, SOLANA.explorer("tx", claim));
  log("payout   ", "expected", tok(expected), "| received", tok(after - before));
  if (after - before !== expected) throw new Error(`payout mismatch: expected ${tok(expected)}, got ${tok(after - before)}`);

  log("PASS: stake -> settle -> claim, on the deployed site, against the real program");
  log("program activity:", SOLANA.explorer("address", SOLANA.programId.toBase58()));
}

main().catch((e) => {
  console.error("\nFAIL:", e instanceof Error ? e.message : e);
  process.exit(1);
});
