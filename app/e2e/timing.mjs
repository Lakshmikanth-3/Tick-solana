/**
 * Times a guest's stakes in the browser: tap to confirmed, close to result, result to paid out.
 * It plays a 1 minute and a 30 second window at the same time, then each on its own, and fails if a
 * result never appears, a stake disappears from the record, or a winner is not paid.
 *
 *   node e2e/timing.mjs        # spends devnet funds from the app's treasury
 */
import { openBrowser, sleep } from "./browser.mjs";

const b = await openBrowser();
const now = () => Date.now() / 1000;
const rows = () => b.js(`(() => { const k = Object.keys(localStorage).find((k) => k.startsWith("tick.solana.positions")); return k ? JSON.parse(localStorage.getItem(k)) : []; })()`);
const notice = () => b.js(`document.querySelector(".terminal-notice")?.innerText.replace(/\\s+/g, " ") ?? ""`);
const failures = [], log = [];

async function stake(label, windowS) {
  await b.click(new RegExp(`^${label}$`), ".term-durations button");
  // Just after a window opens, so the whole of it is available.
  while (!(now() % windowS >= 2 && now() % windowS <= 5)) await sleep(250);
  await b.until(`!document.querySelector(".side-up").disabled && document.querySelector(".strike-stepper:not(.is-loading)")`, "an open window", 60_000);
  const before = (await rows()).length;
  const closesAt = Math.ceil(now() / windowS) * windowS;
  const t0 = now();
  await b.click(/^above/i, ".side-picker button");
  const entry = { label, closesAt, tap: t0 };
  while (now() - t0 < 45 && !entry.confirmed) {
    if ((await rows()).length > before) entry.confirmed = now() - t0;
    await sleep(250);
  }
  if (!entry.confirmed) { failures.push(`${label}: not confirmed after 45s: ${await notice()}`); return null; }
  while (now() - t0 < 60 && now() < closesAt) {
    const n = await notice();
    if (/demo liquidity wallet took/i.test(n)) { entry.matched = now() - t0; break; }
    if (/refunded|nobody took/i.test(n) && !/settles when/i.test(n)) break;
    await sleep(250);
  }
  entry.market = (await rows())[0].market;
  log.push(entry);
  return entry;
}

async function follow(entries, limitS = 90) {
  const end = Math.max(...entries.map((e) => e.closesAt)) + limitS;
  for (const e of entries) console.log(`  ${e.label}: confirmed ${e.confirmed?.toFixed(1)}s, matched ${e.matched?.toFixed(1) ?? "no"}${e.matched ? "s" : ""}, closes in ${(e.closesAt - now()).toFixed(0)}s`);
  while (now() < end) {
    const all = await rows();
    for (const e of entries) {
      const r = all.find((x) => x.market === e.market);
      if (!r) { if (!e.lost) { e.lost = true; failures.push(`${e.label}: the stake vanished from the record ${(now() - e.closesAt).toFixed(0)}s after close`); console.log("  " + failures.at(-1)); } continue; }
      if (r.outcome !== 0 && e.result === undefined) { e.result = now() - e.closesAt; e.outcome = r.outcome === 3 ? "refund" : (r.payout > 0 ? "won" : "lost"); console.log(`  ${e.label}: ${e.outcome} ${e.result.toFixed(1)}s after close`); }
      if (e.outcome === "won" && r.claimed && e.paid === undefined) { e.paid = now() - e.closesAt; console.log(`  ${e.label}: paid ${e.paid.toFixed(1)}s after close`); }
    }
    if (entries.every((e) => e.result !== undefined && (e.outcome !== "won" || e.paid !== undefined))) break;
    await sleep(400);
  }
  for (const e of entries) {
    if (e.result === undefined) failures.push(`${e.label}: no result ${limitS}s after close`);
    else if (e.outcome === "won" && e.paid === undefined) failures.push(`${e.label}: won but never paid`);
    else if (e.outcome === "refund") failures.push(`${e.label}: refunded, nobody took the other side`);
  }
}

try {
  await b.go("/trade");
  await b.click(/try as a guest/i);
  await b.until(`/in your wallet/i.test(document.body.innerText)`, "funding", 60_000);
  console.log("scenario 1: a 1m and a 30s window together");
  const both = [await stake("1m", 60), await stake("30s", 30)].filter(Boolean);
  if (both.length) await follow(both);
  for (const [label, s] of process.env.ONLY_TOGETHER ? [] : [["30s", 30], ["1m", 60]]) {
    console.log(`scenario: ${label} alone`);
    const e = await stake(label, s);
    if (e) await follow([e]);
  }
} catch (e) {
  failures.push(e.message);
}
const f = (v) => (v === undefined ? "-" : `${v.toFixed(1)}s`);
console.log("\nwindow | tap to confirmed | tap to matched | close to result | outcome | close to paid");
for (const e of log) console.log(`${e.label.padEnd(6)} | ${f(e.confirmed)} | ${f(e.matched)} | ${f(e.result)} | ${e.outcome ?? "-"} | ${f(e.paid)}`);
console.log(failures.length ? `\nFAIL\n${failures.join("\n")}` : "\nPASS");
await b.close();
process.exit(failures.length ? 1 : 0);
