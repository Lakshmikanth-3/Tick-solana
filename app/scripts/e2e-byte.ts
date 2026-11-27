/**
 * Plays a whole run of the agent game on a deployed Tick, driven only by the manifest in
 * docs/byte/tick-game.md — the same document byte is given — and checks byte's limits and the spec's
 * recovery rules.
 *
 *   npx tsx scripts/e2e-byte.ts            # https://tick-solana.vercel.app
 *   E2E_APP=http://localhost:3000 npx tsx scripts/e2e-byte.ts
 *
 * The "agent" here is a trivial momentum rule, not an AI: this tests the game, not the player. It
 * needs no secrets, because the game's API needs none.
 */
import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync("../docs/byte/tick-game.md", "utf8").match(/```json\s*([\s\S]*?)```/)![1]).api;
const APP = (process.env.E2E_APP ?? manifest.baseUrl).replace(/\/$/, "");
const LIMIT_MS = 12_000; // byte's timeout per call
const SIZE_LIMIT = 64 * 1024;
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

type State = Record<string, any>;
const timings: { what: string; ms: number }[] = [];
let largest = 0;
let dropped = 0;

async function call(what: string, method: string, path: string, key?: string, body?: unknown) {
  let t0 = Date.now();
  let res: Response | null = null;
  let text = "";
  // A dropped connection is an errored call to byte too; it recovers by calling again, and so does this.
  for (let attempt = 0; res === null; attempt++) {
    try {
      t0 = Date.now();
      res = await fetch(APP + path, {
        method,
        headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      text = await res.text();
    } catch (e) {
      res = null;
      dropped++;
      log(`  network error on ${what}: ${(e as Error).message} ${((e as Error).cause as Error | undefined)?.message ?? ""}`);
      if (attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  const ms = Date.now() - t0;
  timings.push({ what, ms });
  largest = Math.max(largest, text.length);
  return { status: res.status, ms, json: JSON.parse(text) as State };
}

const check = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };

async function main() {
  const started = await call("start", manifest.start.method, manifest.start.path, undefined, { callsign: "e2e" });
  check(started.status === 200, `start failed: ${started.status} ${JSON.stringify(started.json)}`);
  for (const field of Object.values(manifest.start.save) as string[]) check(started.json[field], `start did not return "${field}"`);
  const key = started.json.apiKey as string;
  const run = started.json.tickRun as string;
  log(`start ${started.ms}ms  run ${run}  balance ${started.json.balance}  status ${started.json.status}`);

  // Refusals: no key, somebody else's key, a bad side, revealing nothing.
  const noKey = await call("refusal", "GET", manifest.state.path);
  const forged = await call("refusal", "GET", manifest.state.path, `${run}.${"0".repeat(32)}`);
  const badSide = await call("refusal", "POST", "/api/byte/predict", key, { side: "SIDEWAYS" });
  const nothing = await call("refusal", "POST", "/api/byte/reveal", key);
  log(`refusals: no key ${noKey.status}, forged ${forged.status}, bad side ${badSide.status}, reveal with nothing open -> "${nothing.json.error}"`);
  check(noKey.status === 401 && forged.status === 401 && badSide.status === 400, "a request that should be refused was accepted");

  // Reading has no side effects.
  const a = await call("state", "GET", manifest.state.path, key);
  const b = await call("state", "GET", manifest.state.path, key);
  check(a.json.moves === b.json.moves && a.json.status === b.json.status && a.json.balance === b.json.balance, "reading the state changed it");

  let state = b.json;
  let repeatedChecked = false;
  for (let calls = 0; state.status !== "over"; calls++) {
    check(calls < 100, "the run did not finish within 100 moves");
    if (state.status === "choose") {
      const p = state.recentPrices as { price: number }[];
      const side = p.length > 1 && p[p.length - 1].price >= p[p.length - 2].price ? "ABOVE" : "BELOW";
      const r = await call("predict", "POST", "/api/byte/predict", key, { side });
      state = r.json;
      log(`round ${state.round} predict ${side} ${r.ms}ms -> ${state.error ?? state.message}`);
      if (!repeatedChecked && state.openRound) {
        const again = await call("refusal", "POST", "/api/byte/predict", key, { side });
        check(again.json.error && again.json.balance === state.balance, "a repeated predict staked twice");
        log(`  repeated predict rejected: "${again.json.error}"`);
        repeatedChecked = true;
      }
    } else {
      const r = await call("reveal", "POST", "/api/byte/reveal", key);
      const before = state.moves;
      state = r.json;
      check(r.status === 200, `reveal failed: ${r.status} ${JSON.stringify(state)}`);
      if (state.moves !== before && state.lastRound) {
        log(`  reveal ${r.ms}ms -> ${state.lastRound.result.toUpperCase()} (strike ${state.lastRound.strike}, settled ${state.lastRound.settledAt}) balance ${state.balance}`);
      } else {
        log(`  reveal ${r.ms}ms -> ${state.error ?? state.message}`);
      }
    }
    await new Promise((r) => setTimeout(r, 1500)); // an agent takes a moment to think
  }

  log(`OVER: ${state.wins}W ${state.losses}L, score ${state.score}, outcome ${state.outcome}`);
  const again = await call("state", "GET", manifest.state.path, key);
  check(again.json.status === "over" && again.json.score === state.score, "the finished run did not stay finished");
  check(state.wins + state.losses === state.totalRounds, "not every round resolved to a win or a loss");
  const expected = Number((state.wins * 0.98 - state.losses).toFixed(2));
  check(Math.abs(state.score - expected) < 0.001, `score ${state.score} does not match ${state.wins} wins and ${state.losses} losses (${expected})`);

  // The spectator screen must be frameable by byte's arena, checked with a GET.
  const watch = await fetch(`${APP}/byte/watch/${run}`);
  const csp = watch.headers.get("content-security-policy") ?? "";
  check(watch.status === 200 && watch.headers.get("content-type")?.startsWith("text/html"), "watch page is not 200 text/html");
  check(csp.includes("https://app.bytearena.fun") && !watch.headers.get("x-frame-options"), `watch page cannot be framed: ${csp}`);
  const view = await call("watch", "GET", `/api/byte/watch?run=${run}`);
  check(view.json.status === "over" && !("apiKey" in view.json), "spectator view is wrong or leaks the key");
  log(`watch page: 200 text/html, frame-ancestors ok  ${APP}/byte/watch/${run}`);

  const moves = timings.filter((t) => t.what === "predict" || t.what === "reveal" || t.what === "start" || t.what === "state");
  const slowest = moves.reduce((m, t) => (t.ms > m.ms ? t : m));
  const over = moves.filter((t) => t.ms > LIMIT_MS);
  log(`calls ${timings.length}, slowest ${slowest.what} ${slowest.ms}ms, over 12s: ${over.length}, largest response ${largest} bytes`);
  check(largest < SIZE_LIMIT, "a response exceeded 64 KB");
  check(over.length === 0, `${over.length} call(s) exceeded byte's 12s limit`);
  log(`PASS: a full run on the deployed site, within byte's limits (${dropped} dropped connection(s) recovered)`);
}

main().catch((e) => {
  console.error("\nFAIL:", e instanceof Error ? e.message : e);
  process.exit(1);
});
