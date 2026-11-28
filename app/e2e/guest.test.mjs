/**
 * One guest, from first visit to a settled result, in the browser, on devnet.
 *
 * Spends devnet funds from the app's treasury, and the server funds only a few new guests per hour
 * from one address, so a run straight after several others can be refused.
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { openBrowser, sleep } from "./browser.mjs";

let b, address, market;
before(async () => { b = await openBrowser(); });
after(async () => { await b?.close(); });

const notice = () => b.js(`[...document.querySelectorAll(".terminal-notice, .gift-toast")].map((e) => e.innerText).join(" | ")`);
/** Just after a window opens, so there is time for the stake and the demo liquidity to land. */
async function startOfWindow() {
  while (!(Math.floor(Date.now() / 1000) % 30 >= 3 && Math.floor(Date.now() / 1000) % 30 <= 6)) await sleep(400);
}
async function stake(side) {
  await startOfWindow();
  await b.until(`!document.querySelector(".side-up").disabled && document.querySelector(".strike-stepper:not(.is-loading)")`, "an open window");
  await b.click(new RegExp(`^${side}`, "i"), ".side-picker button");
}

describe("guest journey", () => {
  it("starts without signing up and receives test tokens", async () => {
    await b.go("/trade");
    // The funding message is on screen for nine seconds, so it is recorded as it appears: a slow
    // machine can otherwise look only after it has gone.
    await b.js(`window.__toast = ""; setInterval(() => { const t = document.querySelector(".gift-toast")?.innerText; if (t) window.__toast = t; }, 200)`);
    await b.click(/try as a guest/i);
    await b.until(`/guest/i.test(document.querySelector(".terminal-wallet")?.innerText ?? "")`, "the guest wallet");
    address = await b.js(`(() => { const k = JSON.parse(localStorage.getItem("tick.guest.v1")); return k ? "ok" : null; })()`);
    assert.equal(address, "ok");
    await b.until(`/stake tokens[^]{0,60}in your wallet/i.test(window.__toast)`, "funding", 75_000);
  });

  it("refuses an amount of zero without sending anything", async () => {
    await b.go("/trade");
    await b.js(`(() => { const i = document.querySelector(".amount-custom input") ?? document.querySelector("input.amount-custom"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, "0"); i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await stake("above");
    await b.until(`/above zero/i.test(document.body.innerText)`, "the amount message");
  });

  it("refuses more than the wallet holds, in words", async () => {
    await b.go("/trade");
    await b.js(`(() => { const i = document.querySelector(".amount-custom input") ?? document.querySelector("input.amount-custom"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, "50"); i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await stake("above");
    await b.until(`/not enough|you hold/i.test(document.body.innerText)`, "the balance message", 30_000);
  });

  it("stakes in one tap and demo liquidity takes the other side", async () => {
    await b.go("/trade");
    await b.click(/^\$1$/, ".amount-presets button");
    await stake("above");
    await b.until(`/confirmed on solana/i.test(document.body.innerText)`, `the confirmation; last notice: ${await notice()}`, 40_000);
    await b.screenshot("guest-staked");
    await b.until(`/demo liquidity wallet took below/i.test(document.body.innerText)`, "demo liquidity", 30_000);
  });

  it("does not top the wallet up again on reload", async () => {
    await b.go("/portfolio");
    await sleep(8000);
    assert.doesNotMatch(await b.text(), /in your wallet/i);
    await b.go("/trade");
  });

  it("shows the result when the window closes", async () => {
    await b.until(`document.querySelector(".result-card") && /you (won|lost)/i.test(document.querySelector(".result-card").innerText)`, "the result card", 100_000);
    await b.screenshot("guest-result");
  });

  it("lists the stake in the portfolio, under the right filter", async () => {
    await b.go("/portfolio");
    await b.until(`document.querySelector(".stake-row .pill") && /won|lost/i.test(document.querySelector(".stake-row .pill").innerText)`, "the stake row", 60_000);
    const won = /won/i.test(await b.js(`document.querySelector(".stake-row .pill").innerText`));
    await b.click(won ? /^wins/i : /^losses/i, ".filter-row [role=tab]");
    await b.until(`document.querySelectorAll(".stake-row").length === 1`);
    await b.click(won ? /^losses/i : /^wins/i, ".filter-row [role=tab]");
    await b.until(`/nothing matches/i.test(document.body.innerText)`);
    await b.screenshot("guest-portfolio");
    await b.click(/^all/i, ".filter-row [role=tab]");
    market = await b.until(`document.querySelector(".stake-actions a[href^='/m/']")?.getAttribute("href")`, "the proof link");
  });

  it("opens a proof page with the on-chain evidence", async () => {
    await b.go(market);
    await b.until(`/pyth/i.test(document.body.innerText) && document.querySelector("a[href*='explorer.solana.com']")`, "the proof", 45_000);
    assert.match(await b.text(), /demo liquidity/i);
    await b.screenshot("guest-proof");
  });

  it("opens the public wallet record", async () => {
    await b.go("/portfolio");
    const wallet = await b.until(`document.querySelector("a[href^='/w/']")?.getAttribute("href")`, "the record link");
    await b.go(wallet);
    await b.until(`/SOL\\/USD/.test(document.body.innerText)`, "the record", 45_000);
    await b.go("/leaderboard");
    await b.until(`/demo liquidity/i.test(document.body.innerText)`, "the leaderboard", 45_000);
  });

  it("ends the guest session", async () => {
    await b.go("/trade");
    await b.click(/guest/i, ".terminal-wallet");
    await b.click(/end guest session/i);
    await b.until(`!localStorage.getItem("tick.guest.v1") && /try as a guest/i.test(document.body.innerText)`, "signing out");
  });

  it("no script threw along the way", () => assert.deepEqual(b.exceptions, []));
});
