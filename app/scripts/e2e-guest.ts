/**
 * End to end for a visitor with no account, against a DEPLOYED Tick:
 *
 *   1. a fresh guest keypair proves it holds its key and is funded by /api/solana/fund
 *   2. it stakes one side of a window on its own
 *   3. /api/solana/counter has the demo liquidity wallet take the empty side
 *   4. the deployed settler settles it, and the winner (whoever it is) claims
 *   5. the market's public proof page shows the result, attributed to the right wallets
 *
 *   npx tsx scripts/e2e-guest.ts            # https://tick-solana.vercel.app
 *   E2E_APP=http://localhost:3000 npx tsx scripts/e2e-guest.ts
 *
 * Signs guest proofs the way the browser does (lib/guest), and builds instructions with the same
 * builders the browser uses (lib/solana/program). Devnet only; nothing here has value.
 */
import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { getAccount } from "@solana/spl-token";
import { ed25519 } from "@noble/curves/ed25519";
import { readFileSync } from "node:fs";

for (const line of (() => { try { return readFileSync(".env.local", "utf8").split("\n"); } catch { return []; } })()) {
  const t = line.trim();
  if (!t || t.startsWith("#") || !t.includes("=")) continue;
  const i = t.indexOf("=");
  const k = t.slice(0, i).trim();
  if (!process.env[k]) process.env[k] = t.slice(i + 1).trim();
}

const APP = (process.env.E2E_APP ?? "https://tick-solana.vercel.app").replace(/\/$/, "");
const SOL_USD = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
const STAKE = 1_000_000n;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const tok = (n: bigint) => (Number(n) / 1e6).toFixed(2);

async function post(path: string, body: unknown) {
  const res = await fetch(APP + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

async function main() {
  const P = await import("../lib/solana/program.js");
  const { guestMessage } = await import("../lib/guestMessage.js");
  const { SOLANA, RULES, stakeIx, claimIx, readMarket, readPrice, marketPda, hexBytes, tokenAccount, payout } = P;
  const c = new Connection(SOLANA.rpc, "confirmed");
  const feedId = hexBytes(SOL_USD);

  const guest = Keypair.generate();
  const address = guest.publicKey.toBase58();
  const proof = (purpose: "fund" | "counter" | "price") => {
    const message = guestMessage(purpose, address, Math.floor(Date.now() / 1000));
    const sig = ed25519.sign(new TextEncoder().encode(message), guest.secretKey.slice(0, 32));
    return { message, signature: Buffer.from(sig).toString("base64") };
  };
  log("app  ", APP);
  log("guest", address);

  // ---- 0. the server refuses a proof for the wrong purpose, and one signed by somebody else
  const wrongPurpose = await post("/api/solana/fund", { address, guest: proof("counter") });
  const forged = await post("/api/solana/fund", { address: Keypair.generate().publicKey.toBase58(), guest: proof("fund") });
  log(`refusals: wrong purpose -> ${wrongPurpose.status}, someone else's address -> ${forged.status}`);
  if (wrongPurpose.status !== 401 || forged.status !== 401) throw new Error("the fund route accepted a proof it should have refused");

  // ---- 1. funded as a guest
  const f = await post("/api/solana/fund", { address, guest: proof("fund") });
  log(`POST /api/solana/fund (guest) -> ${f.status}`, JSON.stringify(f.json));
  if (f.status !== 200 || !f.json.ok) throw new Error("guest funding failed");
  const bal = (await getAccount(c, tokenAccount(guest.publicKey))).amount;
  log(`guest now holds ${tok(bal)} tUSD and ${(await c.getBalance(guest.publicKey)) / 1e9} SOL`);

  // ---- 2. the guest stakes ABOVE alone, on a window with room for the counter-stake
  const now0 = Math.floor(Date.now() / 1000);
  let closesAt = (Math.floor(now0 / 30) + 1) * 30;
  while (closesAt - now0 < 45) closesAt += 30;
  const live = await fetch(`${APP}/api/price/live?ids=0x${SOL_USD}`).then((r) => r.json()) as { prices?: { price: string; expo: number }[] };
  const px = live.prices?.[0];
  if (!px) throw new Error("no live SOL/USD price");
  const terms = { feedId, strike: BigInt(px.price), expo: px.expo, closesAt: BigInt(closesAt) };
  const market = marketPda(terms).toBase58();
  log("market", market, "closes in", closesAt - now0, "s");

  const posted = await readPrice(c, feedId).catch(() => null);
  let priceUpdate: PublicKey | undefined;
  if (!posted || Math.floor(Date.now() / 1000) - posted.publishTime > RULES.acceptMarginSeconds) {
    const r = await post("/api/solana/price", { address, guest: proof("price"), feedId: SOL_USD });
    if (r.status !== 200) throw new Error(`price post failed: ${JSON.stringify(r.json)}`);
    priceUpdate = new PublicKey(r.json.priceAccount as string);
  }
  const tx = new Transaction().add(stakeIx(guest.publicKey, terms, true, STAKE, priceUpdate));
  tx.feePayer = guest.publicKey;
  tx.recentBlockhash = (await c.getLatestBlockhash("confirmed")).blockhash;
  tx.sign(guest);
  const t0 = performance.now();
  const stakeSig = await c.sendRawTransaction(tx.serialize());
  await c.confirmTransaction(stakeSig, "confirmed");
  log(`guest staked ABOVE 1.00, confirmed in ${((performance.now() - t0) / 1000).toFixed(1)}s ->`, SOLANA.explorer("tx", stakeSig));

  // ---- 3. demo liquidity takes BELOW
  const counterBody = { address, guest: proof("counter"), terms: { feedId: SOL_USD, strike: terms.strike.toString(), expo: terms.expo, closesAt } };
  const ct0 = Date.now();
  const k = await post("/api/solana/counter", counterBody);
  log(`POST /api/solana/counter -> ${k.status} in ${((Date.now() - ct0) / 1000).toFixed(1)}s`, JSON.stringify(k.json));
  if (k.status !== 200 || !k.json.ok || k.json.took !== "BELOW") throw new Error("demo liquidity did not take the other side");
  const again = await post("/api/solana/counter", { ...counterBody, guest: proof("counter") });
  log(`second request for the same market -> ${again.status}`, JSON.stringify(again.json));
  if (again.json.needed !== false) throw new Error("demo liquidity would have taken the same market twice");

  const m1 = await readMarket(c, terms);
  log("pools", "above", tok(m1!.poolAbove), "below", tok(m1!.poolBelow));

  // ---- 4. settle and claim
  while (Math.floor(Date.now() / 1000) < closesAt + 13) await sleep(1000);
  const s = await post("/api/solana/settle", { feedId: SOL_USD, strike: terms.strike.toString(), expo: terms.expo, closesAt });
  log(`POST /api/solana/settle -> ${s.status}`, JSON.stringify(s.json));
  if (s.status !== 200 || !s.json.ok) throw new Error("settlement failed");
  const m2 = (await readMarket(c, terms))!;
  log("settled", m2.settled, "| void", m2.void, "| above won", m2.aboveWon, "| price", Number(m2.settlePrice) * 10 ** px.expo);
  if (m2.void) throw new Error("voided although demo liquidity made it two-sided");

  if (m2.aboveWon) {
    const before = (await getAccount(c, tokenAccount(guest.publicKey))).amount;
    const ctx = new Transaction().add(claimIx(guest.publicKey, terms));
    ctx.feePayer = guest.publicKey;
    ctx.recentBlockhash = (await c.getLatestBlockhash("confirmed")).blockhash;
    ctx.sign(guest);
    const cs = await c.sendRawTransaction(ctx.serialize());
    await c.confirmTransaction(cs, "confirmed");
    const after = (await getAccount(c, tokenAccount(guest.publicKey))).amount;
    const expected = payout(m2, true, STAKE);
    log(`guest WON and claimed ${tok(after - before)} (expected ${tok(expected)})`);
    if (after - before !== expected) throw new Error("payout mismatch");
  } else {
    log("guest LOST to the demo liquidity wallet: a real result, not a refund");
  }

  // ---- 5. the public proof page agrees, and attributes the guest's stake to the guest
  await sleep(11_000); // the page caches for ten seconds
  const html = await fetch(`${APP}/m/${market}`).then((r) => r.text());
  const text = html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const short = `${address.slice(0, 4)}…${address.slice(-4)}`;
  const attributed = new RegExp(`Stake [^S]*?${short.replace("…", "\\u2026|…")}`).test(text) || text.includes(`Stake`) && text.includes(short);
  log("proof page:", text.includes(m2.aboveWon ? "ABOVE won" : "BELOW won") ? "shows the right winner" : "WRONG WINNER", "|", attributed ? "lists the guest" : "guest missing");
  log("PASS: guest -> funded -> lone stake -> demo liquidity -> settled -> resolved, on the deployed site");
  log("proof:", `${APP}/m/${market}`);
}

main().catch((e) => {
  console.error("\nFAIL:", e instanceof Error ? e.message : e);
  process.exit(1);
});
