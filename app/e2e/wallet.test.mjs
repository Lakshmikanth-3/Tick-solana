/**
 * Signing in with the trader's own wallet, end to end.
 *
 * The test browser gets a stand-in wallet that follows the Wallet Standard (what Phantom and Solflare
 * implement) and holds a throwaway key made in the page. It is not Phantom: it proves the app detects,
 * signs in with and stakes from an external wallet. Spends devnet funds, and creates one test user in
 * the app's Privy dashboard.
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { openBrowser, sleep } from "./browser.mjs";

function standInWallet() {
  const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const base58 = (bytes) => { let n = 0n, out = ""; for (const b of bytes) n = n * 256n + BigInt(b); while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; } for (const b of bytes) { if (b) break; out = "1" + out; } return out; };
  let keys, publicKey;
  // The key is kept for the browser session, as a real wallet keeps its own across page loads.
  const ready = (async () => {
    const algorithm = { name: "Ed25519" };
    let saved = JSON.parse(localStorage.getItem("standin.wallet") ?? "null");
    if (!saved) {
      const pair = await crypto.subtle.generateKey(algorithm, true, ["sign", "verify"]);
      saved = { private: await crypto.subtle.exportKey("jwk", pair.privateKey), public: Array.from(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))) };
      localStorage.setItem("standin.wallet", JSON.stringify(saved));
    }
    keys = { privateKey: await crypto.subtle.importKey("jwk", saved.private, algorithm, false, ["sign"]) };
    publicKey = new Uint8Array(saved.public);
  })();
  const sign = async (bytes) => new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, keys.privateKey, bytes));
  const features = ["solana:signMessage", "solana:signTransaction", "solana:signAndSendTransaction"];
  const chains = ["solana:mainnet", "solana:devnet"];
  let accounts = [];
  const listeners = [];
  window.__wallet = { signed: [], address: null };
  const signTx = async (wire) => {
    const tx = new Uint8Array(wire);
    let at = 0, count = 0, shift = 0, b;
    do { b = tx[at++]; count |= (b & 127) << shift; shift += 7; } while (b & 128);
    const sigStart = at, message = tx.slice(sigStart + 64 * count);
    let m = message[0] & 128 ? 1 : 0;
    const signers = message[m]; m += 3;
    let keysCount = 0; shift = 0; do { b = message[m++]; keysCount |= (b & 127) << shift; shift += 7; } while (b & 128);
    const mine = base58(publicKey);
    for (let i = 0; i < signers; i++) {
      if (base58(message.slice(m + 32 * i, m + 32 * i + 32)) === mine) { tx.set(await sign(message), sigStart + 64 * i); window.__wallet.signed.push("transaction"); return tx; }
    }
    throw new Error("This wallet is not a signer of that transaction.");
  };
  const wallet = {
    version: "1.0.0", name: "Phantom", chains,
    icon: "data:image/svg+xml;base64," + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#a9f"/></svg>'),
    get accounts() { return accounts; },
    features: {
      "standard:connect": { version: "1.0.0", connect: async (input) => { await ready; const trusted = localStorage.getItem("standin.trusted"); if (!accounts.length && (!input?.silent || trusted)) { localStorage.setItem("standin.trusted", "1"); accounts = [{ address: base58(publicKey), publicKey, chains, features }]; window.__wallet.address = accounts[0].address; listeners.forEach((l) => l({ accounts })); } return { accounts }; } },
      "standard:disconnect": { version: "1.0.0", disconnect: async () => { accounts = []; listeners.forEach((l) => l({ accounts })); } },
      "standard:events": { version: "1.0.0", on: (_e, l) => { listeners.push(l); return () => listeners.splice(listeners.indexOf(l), 1); } },
      "solana:signMessage": { version: "1.0.0", signMessage: async (...inputs) => Promise.all(inputs.map(async (i) => { window.__wallet.signed.push("message"); return { signedMessage: i.message, signature: await sign(i.message) }; })) },
      "solana:signTransaction": { version: "1.0.0", supportedTransactionVersions: ["legacy", 0], signTransaction: async (...inputs) => Promise.all(inputs.map(async (i) => ({ signedTransaction: await signTx(i.transaction) }))) },
      "solana:signAndSendTransaction": { version: "1.0.0", supportedTransactionVersions: ["legacy", 0], signAndSendTransaction: async () => { throw new Error("The app should only ask this wallet to sign."); } },
    },
  };
  const register = (api) => api.register(wallet);
  window.addEventListener("wallet-standard:app-ready", (e) => register(e.detail));
  window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: register }));
}

let b;
before(async () => { b = await openBrowser(); await b.send("Page.addScriptToEvaluateOnNewDocument", { source: `(${standInWallet})()` }); });
after(async () => { await b?.close(); });

const onScreen = () => b.js(`[...document.querySelectorAll("button, [role=alert], [role=status]")].filter((e) => e.offsetParent).map((e) => e.innerText.trim().replace(/\\s+/g, " ")).filter(Boolean).join(" ; ").slice(0, 700)`);
const explain = async (what, promise) => { try { return await promise; } catch (e) { await b.screenshot("wallet-failed"); throw new Error(`${what}: ${e.message}. On screen: ${await onScreen()}`); } };

describe("own wallet", () => {
  it("is listed under Use a wallet and signs in", async () => {
    await b.go("/trade");
    await sleep(3000);
    await explain("log in button", b.click(/^log in$/i));
    await explain("wallet option", b.click(/use a wallet/i));
    await explain("the wallet in the list", b.click(/phantom/i, "button", 25_000));
    await explain("signed in", b.until(`window.__wallet.address && document.querySelector(".terminal-wallet")?.innerText.includes(window.__wallet.address.slice(0, 4))`, "the wallet address in the header", 45_000));
    await b.screenshot("wallet-signed-in");
  });

  it("is funded with test tokens", async () => {
    await b.js(`window.__toast = ""; setInterval(() => { const t = document.querySelector(".gift-toast")?.innerText; if (t) window.__toast = t; }, 200)`);
    await explain("funding", b.until(`/in your wallet/i.test(window.__toast) || /pays|tap a side/i.test(document.body.innerText)`, "funding", 60_000));
    await sleep(8000);
  });

  it("signs a stake that confirms and is matched", async () => {
    await explain("1m", b.click(/^1m$/, ".term-durations button"));
    while (!(Math.floor(Date.now() / 1000) % 60 >= 2 && Math.floor(Date.now() / 1000) % 60 <= 5)) await sleep(300);
    await b.until(`!document.querySelector(".side-up").disabled && document.querySelector(".strike-stepper:not(.is-loading)")`, "an open window", 60_000);
    await b.click(/^above/i, ".side-picker button");
    await explain("confirm sheet", b.click(/^stake above$/i, "button", 8000));
    await explain("confirmation", b.until(`/confirmed on solana/i.test(document.body.innerText)`, "the confirmation", 45_000));
    await explain("demo liquidity", b.until(`/demo liquidity wallet took/i.test(document.body.innerText)`, "the other side", 30_000));
    assert.ok((await b.js(`window.__wallet.signed.filter((x) => x === "transaction").length`)) >= 1);
    await b.screenshot("wallet-staked");
  });

  it("shows the result and collects any winnings", async () => {
    await explain("result", b.until(`/you (won|lost)/i.test(document.querySelector(".result-card")?.innerText ?? "")`, "the result", 110_000));
    if (await b.js(`/you won/i.test(document.querySelector(".result-card").innerText)`)) {
      await explain("payout", b.until(`/paid to your wallet/i.test(document.querySelector(".result-card").innerText)`, "the payout", 40_000));
    }
    await b.screenshot("wallet-result");
  });

  it("shows the stake in the portfolio after a reload", async () => {
    await b.go("/portfolio");
    await explain("portfolio", b.until(`document.querySelectorAll(".stake-row").length === 1`, "the stake", 60_000));
  });

  it("no script threw along the way", () => assert.deepEqual(b.exceptions, []));
});
