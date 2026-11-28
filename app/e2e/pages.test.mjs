/** Every screen and the controls on it, signed out. Spends nothing. */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { openBrowser, sleep, BASE } from "./browser.mjs";

let b;
before(async () => { b = await openBrowser(); });
after(async () => { await b?.close(); });

const PAGES = [
  ["/", /Thirty seconds/i],
  ["/trade", /Window closes in/i],
  ["/markets", /Pick a market/i],
  ["/portfolio", /Every stake, and how it ended/i],
  ["/leaderboard", /Leaderboard/i],
  ["/terms", /Terms of Use/i],
  ["/privacy", /Privacy Policy/i],
];

describe("pages", () => {
  for (const [path, expected] of PAGES) {
    it(`${path} renders`, async () => {
      await b.go(path);
      assert.match(await b.text(), expected);
      await b.screenshot(`page${path.replaceAll("/", "-")}`);
    });
  }

  it("an unknown address shows the not-found page", async () => {
    const res = await fetch(`${BASE}/no-such-page`);
    assert.equal(res.status, 404);
  });

  it("the not-found page leads somewhere that exists", async () => {
    await b.go("/no-such-page");
    const href = await b.until(`document.querySelector("main a[href]")?.getAttribute("href")`);
    assert.equal((await fetch(BASE + href)).status, 200, href);
  });

  it("every internal link on the landing page resolves", async () => {
    await b.go("/");
    const links = await b.js(`[...new Set([...document.querySelectorAll("a[href^='/']")].map((a) => a.getAttribute("href")))]`);
    assert.ok(links.length >= 5, "expected navigation links");
    for (const href of links) assert.equal((await fetch(BASE + href)).status, 200, href);
  });

  it("the landing page shows figures read from the chain", async () => {
    await b.go("/");
    await b.until(`/markets settled/i.test(document.body.innerText)`, "live stats");
  });

  it("a shared link has a preview image", async () => {
    const html = await (await fetch(BASE)).text();
    const image = html.match(/property="og:image" content="([^"]+)"/)?.[1];
    assert.ok(image, "no og:image tag");
    const res = await fetch(BASE + new URL(image).pathname);
    assert.match(res.headers.get("content-type") ?? "", /^image\//);
  });

  it("the leaderboard discloses the demo liquidity wallet", async () => {
    const html = await (await fetch(`${BASE}/leaderboard`)).text();
    assert.match(html, /demo liquidity/i);
  });

  it("the manifest names only pages that exist", async () => {
    const m = await (await fetch(`${BASE}/manifest.webmanifest`)).json();
    for (const path of [m.start_url, ...m.shortcuts.map((s) => s.url)]) assert.equal((await fetch(BASE + path)).status, 200, path);
  });
});

describe("controls", () => {
  it("the log in dialog opens, offers guest mode and closes", async () => {
    await b.go("/markets");
    await b.click(/^log in$/i);
    await b.until(`document.querySelector(".auth-panel")`, "the dialog");
    assert.match(await b.js(`document.querySelector(".auth-panel").innerText`), /guest/i);
    await b.screenshot("auth-dialog");
    await b.js(`document.querySelector(".auth-close").click()`);
    await b.until(`!document.querySelector(".auth-panel")`, "the dialog to close");
  });

  it("the dark theme is applied and remembered", async () => {
    await b.go("/trade");
    await b.click(/switch to dark theme/i);
    await b.until(`document.documentElement.dataset.theme === "dark"`);
    await b.go("/markets");
    assert.equal(await b.js(`document.documentElement.dataset.theme`), "dark");
    await b.screenshot("dark-markets");
    await b.js(`localStorage.setItem("tick.theme", "light")`);
  });

  it("the markets board filters by window length and asset", async () => {
    await b.go("/markets");
    await b.until(`document.querySelectorAll(".board-grid .card-hit").length > 0`, "market cards");
    for (const bar of [".board-durations", ".board-assets"]) {
      await b.js(`document.querySelectorAll("${bar} [role=tab]")[1].click()`);
      await sleep(500);
      assert.equal(await b.js(`document.querySelectorAll("${bar} [role=tab]")[1].getAttribute("aria-selected")`), "true", bar);
    }
  });

  it("a market card opens the terminal", async () => {
    await b.go("/markets");
    await b.until(`document.querySelector(".board-grid .card-hit")`, "a market card");
    await b.js(`document.querySelector(".board-grid .card-hit").click()`);
    await b.until(`location.pathname !== "/markets" && /window closes in/i.test(document.body.innerText)`, "the terminal");
  });

  it("the terminal changes window length, candle length, strike and amount", async () => {
    await b.go("/trade");
    await b.click(/^2m$/, ".term-durations button");
    await b.until(`document.querySelector(".term-durations .is-active").innerText === "2m"`);
    await b.click(/^15s$/, ".tv-frames button");
    await b.until(`document.querySelector(".tv-frames .is-active").innerText === "15s"`);
    const strike = () => b.js(`document.querySelector(".strike-value")?.innerText`);
    await b.until(`document.querySelector(".strike-stepper:not(.is-loading) .strike-value")`, "the strike");
    const before_ = await strike();
    await b.click(/higher price/i);
    await b.until(`document.querySelector(".strike-value").innerText !== ${JSON.stringify(before_)}`, "a new strike");
    await b.click(/^\$2$/, ".amount-presets button");
    await b.until(`/stake 2 tUSD|log in to take a side/i.test(document.body.innerText)`);
  });

  it("the chart draws, with no empty volume pane", async () => {
    await b.go("/trade");
    await b.until(`document.querySelectorAll(".tv-plot canvas").length > 0`, "the chart");
    assert.doesNotMatch(await b.text(), /tUSD staked/i);
  });

  it("Mainnet says plainly that it is not live", async () => {
    await b.go("/trade");
    await b.click(/^mainnet$/i);
    await b.until(`/mainnet is coming/i.test(document.body.innerText)`);
  });
});

describe("mobile, 390px wide", () => {
  before(() => b.mobile(true));
  after(() => b.mobile(false));
  for (const [path] of PAGES) {
    it(`${path} does not scroll sideways`, async () => {
      await b.go(path);
      assert.ok((await b.js(`document.documentElement.scrollWidth - innerWidth`)) <= 0);
      await b.screenshot(`mobile${path.replaceAll("/", "-")}`);
    });
  }
});

describe("across everything above", () => {
  it("no script on any page threw", () => assert.deepEqual(b.exceptions, []));

  it("no server error came back from the app", () => {
    // 503 from /api/strike is the documented "Pyth does not have that instant yet", which the page retries.
    const errors = b.badResponses.filter((r) => r.url.startsWith(BASE) && r.status >= 500 && !(r.status === 503 && r.url.includes("/api/strike")));
    assert.deepEqual(errors, []);
  });

  it("the browser talks to no other blockchain", () => {
    const other = [...b.hosts].filter((h) => /monad|infura|alchemy|ethereum|etherscan|polygon|arbitrum|optimism|base\.org|bsc|avax|sepolia/i.test(h));
    assert.deepEqual(other, []);
    assert.ok([...b.hosts].some((h) => /solana/i.test(h) || h.includes("helius")), `no Solana RPC among ${[...b.hosts]}`);
  });
});
