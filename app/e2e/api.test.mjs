/** What the server must refuse. Spends nothing: every request here should be turned away or only read. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { BASE } from "./browser.mjs";

const SOL_USD = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
const post = (path, body) => fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });

/** A real keypair and its base58 address, using nothing outside Node. */
function wallet() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ type: "spki", format: "der" }).subarray(-32);
  let n = BigInt("0x" + raw.toString("hex"));
  let address = "";
  while (n > 0n) { address = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"[Number(n % 58n)] + address; n /= 58n; }
  // Base58 writes each leading zero byte as "1"; without this, about one key in 256 gives a bad address.
  for (const byte of raw) { if (byte) break; address = "1" + address; }
  const proof = (purpose, at = Math.floor(Date.now() / 1000)) => {
    const message = `tick:${purpose}:${address}:${at}`;
    return { message, signature: sign(null, Buffer.from(message), privateKey).toString("base64") };
  };
  return { address, proof };
}

describe("routes that spend the treasury require proof of a wallet", () => {
  for (const route of ["fund", "price", "counter"]) {
    const url = `/api/solana/${route}`;
    it(`${route}: no wallet`, async () => assert.equal((await post(url, { feedId: SOL_USD })).status, 400));
    it(`${route}: wallet but no proof`, async () => assert.equal((await post(url, { address: wallet().address, feedId: SOL_USD })).status, 401));
    it(`${route}: someone else's address`, async () => {
      const a = wallet(), b = wallet();
      assert.equal((await post(url, { address: b.address, guest: a.proof(route), feedId: SOL_USD })).status, 401);
    });
    it(`${route}: a proof for another purpose`, async () => {
      const a = wallet();
      assert.equal((await post(url, { address: a.address, guest: a.proof(route === "fund" ? "price" : "fund"), feedId: SOL_USD })).status, 401);
    });
    it(`${route}: an expired proof`, async () => {
      const a = wallet();
      assert.equal((await post(url, { address: a.address, guest: a.proof(route, Math.floor(Date.now() / 1000) - 3600), feedId: SOL_USD })).status, 401);
    });
    it(`${route}: a made-up sign-in token`, async () => assert.equal((await post(url, { address: wallet().address, token: "not-a-token", feedId: SOL_USD })).status, 401));
    it(`${route}: not JSON`, async () => assert.equal((await post(url, "nonsense")).status, 400));
  }
});

describe("settlement", () => {
  const closesAt = (Math.floor(Date.now() / 1000 / 30) + 20) * 30;
  it("refuses missing terms", async () => assert.equal((await post("/api/solana/settle", {})).status, 400));
  it("refuses to settle an open window", async () => assert.equal((await post("/api/solana/settle", { feedId: SOL_USD, strike: "1", expo: -8, closesAt })).status, 425));
});

describe("prices and strikes", () => {
  const closesAt = () => Math.floor(Date.now() / 1000 / 30) * 30 + 30;
  const strike = (q) => fetch(`${BASE}/api/strike?${q}`);
  it("gives everyone the same strike for the current window", async () => {
    const q = `feedId=0x${SOL_USD}&closesAt=${closesAt()}&window=30`;
    const [a, b] = [await strike(q), await strike(q)];
    assert.equal(a.status, 200);
    assert.equal((await a.json()).strike, (await b.json()).strike);
  });
  it("refuses an unknown feed", async () => assert.equal((await strike(`feedId=0x00&closesAt=${closesAt()}&window=30`)).status, 400));
  it("refuses a close off the grid", async () => assert.equal((await strike(`feedId=0x${SOL_USD}&closesAt=${closesAt() + 7}&window=30`)).status, 400));
  it("refuses an unsupported window", async () => assert.equal((await strike(`feedId=0x${SOL_USD}&closesAt=${closesAt()}&window=45`)).status, 400));
  it("refuses to look up old history", async () => assert.equal((await strike(`feedId=0x${SOL_USD}&closesAt=${closesAt() - 3600}&window=30`)).status, 400));
  it("serves live prices", async () => {
    const body = await (await fetch(`${BASE}/api/price/live?ids=0x${SOL_USD}`)).json();
    assert.ok(Number(body.prices[0].price) > 0);
  });
});

describe("public reads", () => {
  it("chain stats", async () => {
    const s = await (await fetch(`${BASE}/api/chain/stats`)).json();
    assert.ok(s.markets >= s.settled && s.settled >= 0);
  });
  it("live markets", async () => assert.ok((await (await fetch(`${BASE}/api/markets/live`)).json()).markets.length > 0));
  it("the agent manifest is served", async () => assert.equal((await fetch(`${BASE}/byte-game.md`)).status, 200));
  it("an unknown agent run is refused", async () => assert.ok((await fetch(`${BASE}/api/byte/state?run=nope`)).status < 500));
});
