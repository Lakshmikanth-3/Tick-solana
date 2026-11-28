/**
 * A small driver for the installed Chrome over the DevTools protocol, so the browser tests need no
 * packages and no browser download. Set CHROME_PATH if Chrome is somewhere unusual.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const BASE = (process.env.E2E_APP ?? "https://tick-solana.vercel.app").replace(/\/$/, "");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function chromePath() {
  const found = [
    process.env.CHROME_PATH,
    `${process.env.ProgramFiles}\\Google\\Chrome\\Application\\chrome.exe`,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].find((p) => p && existsSync(p));
  if (!found) throw new Error("Chrome not found. Set CHROME_PATH.");
  return found;
}

export async function openBrowser() {
  const profile = mkdtempSync(join(tmpdir(), "tick-e2e-"));
  const port = 9400 + Math.floor(Math.random() * 400);
  const chrome = spawn(chromePath(), [
    "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    "--no-first-run", "--window-size=1366,850", "about:blank",
  ], { stdio: "ignore" });

  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(500);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); } catch { /* not up yet */ }
  }
  if (!target) { chrome.kill(); throw new Error("Chrome did not start."); }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const pending = new Map();
  /** Everything that went wrong on any page, and every host the app talked to. */
  const exceptions = [], badResponses = [], hosts = new Set();
  const send = (method, params = {}) => new Promise((resolve) => { pending.set(++id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { pending.get(m.id)?.(m.result); pending.delete(m.id); return; }
    const p = m.params;
    if (m.method === "Runtime.exceptionThrown") exceptions.push(String(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text).slice(0, 300));
    if (m.method === "Network.responseReceived" && p.response.status >= 400) badResponses.push({ status: p.response.status, url: p.response.url });
    const url = m.method === "Network.requestWillBeSent" ? p.request.url : m.method === "Network.webSocketCreated" ? p.url : null;
    if (url && /^(https?|wss?):/.test(url)) hosts.add(new URL(url).host);
  };
  for (const d of ["Page", "Runtime", "Network"]) await send(`${d}.enable`);

  const js = async (expression) => {
    const out = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (out?.exceptionDetails) throw new Error(out.exceptionDetails.exception?.description ?? "evaluate failed");
    return out?.result?.value;
  };
  /** Polls until the expression is truthy and returns it. */
  const until = async (expression, what = expression, ms = 30_000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      // A page element cannot be sent back by value, so it is reported as found.
      const v = await js(`(() => { const v = (${expression}); return v instanceof Node ? true : v; })()`).catch(() => null);
      if (v) return v;
      await sleep(300);
    }
    throw new Error(`Timed out waiting for ${what}`);
  };
  const text = () => js(`document.body.innerText.replace(/\\s+/g, " ")`);
  const go = async (path) => {
    await send("Page.navigate", { url: path.startsWith("http") ? path : BASE + path });
    await sleep(600);
    await until(`document.readyState === "complete"`, `${path} to load`, 75_000);
    await sleep(1500); // let React hydrate and the first reads land
  };
  /** Clicks the first visible, enabled control whose text or label matches. */
  const click = async (re, selector = "button, a, [role=tab], [role=menuitem]", ms = 20_000) => {
    const find = `(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.offsetParent && !e.disabled && ${re}.test((e.innerText || e.getAttribute("aria-label") || "").trim().replace(/\\s+/g, " "))); if (!e) return null; e.click(); return true; })()`;
    return until(find, `a control matching ${re} in ${selector}`, ms);
  };
  const mobile = (on) => on
    ? send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
    : send("Emulation.clearDeviceMetricsOverride");
  const screenshot = async (name) => {
    const dir = process.env.E2E_SHOTS;
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    const shot = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(dir, `${name}.png`), Buffer.from(shot.data, "base64"));
  };
  const close = async () => {
    await Promise.race([send("Browser.close"), sleep(3000)]);
    ws.close();
    chrome.kill();
    await sleep(800);
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome may still hold a file */ }
  };
  return { send, js, until, text, go, click, mobile, screenshot, close, exceptions, badResponses, hosts };
}
