import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction, createMintToInstruction, getAccount, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  SOLANA, stakeIx, settleIx, claimIx, readMarket, readPosition, hexBytes, decodeMarketAccount, type Terms,
} from "@/lib/solana/program";
import { postPriceUpdate, treasury } from "@/lib/server/postPrice";
import { freshViews, type PositionView } from "@/lib/server/chain";
import { feedBySymbol, fetchOpenPrice } from "@/lib/pyth";

/**
 * Tick as a game an AI agent can play (built to byte's game spec, app.bytearena.fun/api/game-spec).
 *
 * An agent gets its own devnet wallet and a bankroll, and calls five rounds: ABOVE or BELOW the
 * current SOL price, about twenty-five seconds out. Every round is a real market in the Tick program;
 * the demo liquidity wallet takes the other side in the same transaction.
 *
 * SPENDING LIMITS. The agent never holds a key. This server signs for it, and signs only what these
 * rules allow: one fixed stake per round, one open round at a time, five rounds, and nothing but
 * stake, settle and claim on the Tick program. Those limits are enforced here, not by the program.
 *
 * NO DATABASE. The agent's wallet is derived from the run id with a server secret, so the whole run —
 * rounds played, the open round, wins, balance — is read back from the program's accounts. A restart,
 * a different server instance or a dropped connection loses nothing, and reading state changes nothing.
 */
export const ROUNDS = 5;
const STAKE = 1_000_000n; // 1.00 tUSD
const BANKROLL = 5_000_000n; // 5.00 tUSD
/** Rent for five markets this wallet may open, plus fees. */
const AGENT_LAMPORTS = 60_000_000; // 0.06 SOL
const WINDOW_SECONDS = 25;
const FEED = feedBySymbol("SOL/USD");
const FEED_HEX = FEED.id.slice(2);

const connection = new Connection(SOLANA.rpc, "confirmed");

export class ByteError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

function house(): Keypair {
  const k = treasury();
  if (!k) throw new ByteError("The game server is not configured.", 503);
  return k;
}

const hmac = (label: string) => createHmac("sha256", Buffer.from(house().secretKey)).update(label).digest();
const RUN_ID = /^t[0-9a-f]{16}$/;

export const agentWallet = (runId: string) => Keypair.fromSeed(hmac(`byte-wallet:${runId}`));
const keyFor = (runId: string) => `${runId}.${hmac(`byte-key:${runId}`).toString("hex").slice(0, 32)}`;

/** The run a Bearer key belongs to. The run id alone is public (it is in the spectator URL). */
export function runFromRequest(req: Request): string {
  const key = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  const runId = key.split(".")[0];
  if (!RUN_ID.test(runId)) throw new ByteError("Missing or unknown apiKey. Start a run first.", 401);
  const expected = Buffer.from(keyFor(runId));
  const given = Buffer.from(key);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new ByteError("That apiKey does not match the run.", 401);
  return runId;
}

export const isRunId = (s: string) => RUN_ID.test(s);

/* ------------------------------------------------------------------ prices */

let priceCache: { at: number; value: { secondsAgo: number; price: number }[] } | null = null;

/** SOL/USD now and at points over the last two minutes, from Pyth's history. */
async function recentPrices() {
  if (priceCache && Date.now() - priceCache.at < 2_000) return priceCache.value;
  const now = Math.floor(Date.now() / 1000);
  const points = await Promise.all(
    [120, 60, 30, 15, 2].map((secondsAgo) =>
      fetchOpenPrice(FEED.id, now - secondsAgo)
        .then((p) => ({ secondsAgo, price: Number((Number(p.price) * 10 ** p.expo).toFixed(4)) }))
        .catch(() => null),
    ),
  );
  const value = points.filter((p): p is { secondsAgo: number; price: number } => p !== null);
  priceCache = { at: Date.now(), value };
  return value;
}

/* ------------------------------------------------------------------ state: reads only */

export interface ByteState {
  game: "Tick";
  tickRun: string;
  status: "choose" | "waiting" | "reveal" | "over";
  message: string;
  moves: number;
  round: number;
  totalRounds: number;
  market: string;
  priceNow: number | null;
  recentPrices: { secondsAgo: number; price: number }[];
  balance: number;
  score: number;
  wins: number;
  losses: number;
  canPredict: boolean;
  canReveal: boolean;
  openRound: { side: "ABOVE" | "BELOW"; stake: number; strike: number; secondsLeft: number; proof: string } | null;
  lastRound: { side: "ABOVE" | "BELOW"; strike: number; settledAt: number | null; result: string; payout: number; proof: string } | null;
  history: ("won" | "lost" | "void")[];
  wallet: string;
  outcome?: "won" | "lost" | "even";
  error?: string;
}

async function balanceOf(owner: PublicKey): Promise<number> {
  const ata = getAssociatedTokenAddressSync(SOLANA.mint, owner, true);
  return getAccount(connection, ata).then((a) => Number(a.amount) / 1e6).catch(() => 0);
}

/** A round is finished once it is resolved and claimed; the claim is the last thing a reveal does. */
const isOpen = (v: PositionView) => v.outcome === "open" || v.outcome === "settling" || !v.claimed;

export async function readState(runId: string, origin: string, note?: { message?: string; error?: string }): Promise<ByteState> {
  const wallet = agentWallet(runId).publicKey;
  const [views, balance, prices] = await Promise.all([
    freshViews(wallet.toBase58()),
    balanceOf(wallet),
    recentPrices(),
  ]);
  const rounds = [...views].sort((a, b) => a.closesAt - b.closesAt);
  const open = rounds.find(isOpen) ?? null;
  const done = rounds.filter((v) => !isOpen(v));
  const last = done[done.length - 1] ?? null;
  const wins = done.filter((v) => v.outcome === "won").length;
  const losses = done.filter((v) => v.outcome === "lost").length;
  const secondsLeft = open ? Math.max(0, open.closesAt - Math.floor(Date.now() / 1000)) : 0;
  const over = !open && rounds.length >= ROUNDS;
  const status: ByteState["status"] = over ? "over" : !open ? "choose" : secondsLeft > 0 ? "waiting" : "reveal";
  const score = Number((balance - Number(BANKROLL) / 1e6 + (open ? open.stake : 0)).toFixed(2));
  const proof = (v: PositionView) => `${origin}/m/${v.market}`;

  const message =
    status === "over" ? `Run over: ${wins} won, ${losses} lost, ${score >= 0 ? "+" : ""}${score} tUSD.`
    : status === "choose" ? `Round ${rounds.length + 1} of ${ROUNDS}: call "predict" with side ABOVE or BELOW.`
    : status === "waiting" ? `Your ${open!.side} call is on chain. ${secondsLeft}s until the window closes; call "reveal".`
    : `The window has closed. Call "reveal" to settle it on Solana.`;

  return {
    game: "Tick",
    tickRun: runId,
    status,
    message: note?.message ?? message,
    // Rises by one when a round is placed and by one when it is resolved.
    moves: rounds.length + done.length,
    round: Math.min(ROUNDS, open ? rounds.length : rounds.length + (over ? 0 : 1)),
    totalRounds: ROUNDS,
    market: "SOL/USD",
    priceNow: prices.length ? prices[prices.length - 1].price : null,
    recentPrices: prices,
    balance: Number(balance.toFixed(2)),
    score,
    wins,
    losses,
    canPredict: status === "choose",
    canReveal: status === "waiting" || status === "reveal",
    openRound: open
      ? { side: open.side, stake: open.stake, strike: Number(open.strike.toFixed(4)), secondsLeft, proof: proof(open) }
      : null,
    lastRound: last
      ? {
          side: last.side,
          strike: Number(last.strike.toFixed(4)),
          settledAt: last.settlePrice === null ? null : Number(last.settlePrice.toFixed(4)),
          result: last.outcome,
          payout: last.payout ?? 0,
          proof: proof(last),
        }
      : null,
    history: done.map((v) => v.outcome as "won" | "lost" | "void"),
    wallet: wallet.toBase58(),
    ...(over ? { outcome: score > 0 ? ("won" as const) : score < 0 ? ("lost" as const) : ("even" as const) } : {}),
    ...(note?.error ? { error: note.error } : {}),
  };
}

/* ------------------------------------------------------------------ moves */

export async function startRun(): Promise<{ runId: string; apiKey: string }> {
  const payer = house();
  if ((await connection.getBalance(payer.publicKey)) < 300_000_000) {
    throw new ByteError("The game's devnet treasury is low on SOL. Try again later.", 503);
  }
  const runId = `t${randomBytes(8).toString("hex")}`;
  const agent = agentWallet(runId).publicKey;
  const ata = getAssociatedTokenAddressSync(SOLANA.mint, agent, true);
  const tx = new Transaction().add(
    SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: agent, lamports: AGENT_LAMPORTS }),
    createAssociatedTokenAccountInstruction(payer.publicKey, ata, agent, SOLANA.mint),
    createMintToInstruction(SOLANA.mint, ata, payer.publicKey, BANKROLL),
  );
  await sendAndConfirmTransaction(connection, tx, [payer], { commitment: "confirmed" });
  return { runId, apiKey: keyFor(runId) };
}

/** One move at a time per run on this instance, so a retried call cannot race the first. */
const busy = new Set<string>();
async function exclusively<T>(runId: string, move: () => Promise<T>): Promise<T> {
  if (busy.has(runId)) throw new ByteError("Your previous move is still being processed. Read the state in a few seconds.", 409);
  busy.add(runId);
  try { return await move(); } finally { busy.delete(runId); }
}

async function priceIn(account: string): Promise<{ price: bigint; expo: number }> {
  const info = await connection.getAccountInfo(new PublicKey(account), "confirmed");
  if (!info) throw new ByteError("The posted price is not visible yet. Call the move again.", 503);
  const v = new DataView(info.data.buffer, info.data.byteOffset, info.data.byteLength);
  const o = 40 + (v.getUint8(40) === 1 ? 1 : 2);
  return { price: v.getBigInt64(o + 32, true), expo: v.getInt32(o + 48, true) };
}

/**
 * Waits for a confirmed transaction to show up in the account reads.
 *
 * The public RPC answers `getProgramAccounts` from a node that can trail the one that confirmed the
 * transaction. Answering from the old picture would tell the agent its call never happened, and the
 * agent would reasonably make it again. So a move is not reported until it is visible.
 */
async function stateOnce(
  runId: string,
  origin: string,
  landed: (s: ByteState) => boolean,
  note?: { message?: string },
): Promise<ByteState> {
  let state = await readState(runId, origin, note);
  for (let i = 0; i < 4 && !landed(state); i++) {
    await new Promise((r) => setTimeout(r, 500));
    state = await readState(runId, origin, note);
  }
  if (landed(state)) return state;
  return {
    ...state,
    status: "waiting",
    canPredict: false,
    canReveal: true,
    message: "Your move is confirmed on chain and still appearing. Do not repeat it: call reveal.",
  };
}

export function predict(runId: string, side: "ABOVE" | "BELOW", round: number | null, origin: string): Promise<ByteState> {
  return exclusively(runId, async () => {
    const payer = house();
    const agent = agentWallet(runId);
    // The wallet's token balance is a second witness against a lagging position list: it must equal
    // the bankroll, less every stake listed, plus every payout collected. Anything less means a stake
    // has landed that the list does not show yet.
    const [views, held] = await Promise.all([freshViews(agent.publicKey.toBase58()), balanceOf(agent.publicKey)]);
    const accounted = Number(BANKROLL) / 1e6 - views.reduce((n, v) => n + v.stake - (v.claimed ? (v.payout ?? 0) : 0), 0);
    if (held < accounted - 0.001) {
      return readState(runId, origin, { error: "Your last move is still appearing on chain. Nothing new was staked. Call reveal." });
    }
    if (views.some(isOpen)) return readState(runId, origin, { error: "A round is already open, so nothing new was staked. Call reveal." });
    if (views.length >= ROUNDS) return readState(runId, origin, { error: "The run is over; no more rounds." });
    if (round !== null && round !== views.length + 1) {
      return readState(runId, origin, { error: `This is round ${views.length + 1}, not ${round}. Nothing was staked.` });
    }

    const houseAta = getAssociatedTokenAddressSync(SOLANA.mint, payer.publicKey, true);
    const houseHeld = await getAccount(connection, houseAta).then((a) => a.amount).catch(() => 0n);
    if (houseHeld < STAKE) {
      await sendAndConfirmTransaction(
        connection,
        new Transaction().add(createMintToInstruction(SOLANA.mint, houseAta, payer.publicKey, 1_000_000_000n)),
        [payer],
        { commitment: "confirmed" },
      );
    }

    // The strike is the price just posted: the same number both sides are staking against.
    const { priceAccount } = await postPriceUpdate(payer, FEED_HEX);
    const { price, expo } = await priceIn(priceAccount);
    const closesAt = Math.floor(Date.now() / 1000) + WINDOW_SECONDS;
    const terms: Terms = { feedId: hexBytes(FEED_HEX), strike: price, expo, closesAt: BigInt(closesAt) };
    const update = new PublicKey(priceAccount);
    const above = side === "ABOVE";
    // Both sides in one transaction: the market is two-sided the moment it exists, or not at all.
    const tx = new Transaction().add(
      stakeIx(agent.publicKey, terms, above, STAKE, update),
      stakeIx(payer.publicKey, terms, !above, STAKE, update),
    );
    try {
      await sendAndConfirmTransaction(connection, tx, [agent, payer], { commitment: "confirmed" });
    } catch (e) {
      console.error("[tick] byte predict failed:", e);
      return readState(runId, origin, { error: "The stake did not land (the price moved on or the network was busy). Nothing was taken. Call predict again." });
    }
    return stateOnce(runId, origin, (s) => s.openRound !== null, {
      message: `${side} placed at $${(Number(price) * 10 ** expo).toFixed(4)}. The window closes in about ${WINDOW_SECONDS}s; call reveal.`,
    });
  });
}

/** How long a reveal waits for an open window before answering "not yet". Calls time out at 12s. */
const MAX_WAIT_MS = 6_000;

export function reveal(runId: string, origin: string): Promise<ByteState> {
  return exclusively(runId, async () => {
    const payer = house();
    const agent = agentWallet(runId);
    const views = await freshViews(agent.publicKey.toBase58());
    const open = views.find(isOpen);
    if (!open) return readState(runId, origin, { error: "There is no open round to reveal. Call predict." });

    const info = await connection.getAccountInfo(new PublicKey(open.market));
    const market = info ? decodeMarketAccount(new PublicKey(open.market), info.data) : null;
    if (!market) throw new ByteError("That market could not be read. Call reveal again.", 503);
    const terms: Terms = { feedId: hexBytes(market.feedId), strike: market.strike, expo: market.expo, closesAt: BigInt(market.closesAt) };

    // Pyth's history needs a moment to hold the price for the close second.
    const readyIn = (market.closesAt + 2) * 1000 - Date.now();
    if (!market.settled && readyIn > 0) {
      // Wait here rather than make the agent spin; settle on the next call, with the full time budget.
      await new Promise((r) => setTimeout(r, Math.min(readyIn, MAX_WAIT_MS)));
      return readState(runId, origin, {
        message: readyIn > MAX_WAIT_MS ? "The window is still open. Call reveal again." : "The window has closed. Call reveal once more to settle it.",
      });
    }

    const tx = new Transaction();
    if (!market.settled) {
      const { priceAccount } = await postPriceUpdate(payer, market.feedId, market.closesAt);
      tx.add(settleIx(payer.publicKey, terms, new PublicKey(priceAccount)));
    }
    tx.add(claimIx(agent.publicKey, terms));
    try {
      await sendAndConfirmTransaction(connection, tx, [payer, agent], { commitment: "confirmed" });
    } catch (e) {
      // Settlement is permissionless, so somebody else may have settled or the claim may have landed.
      const [after, position] = await Promise.all([
        readMarket(connection, terms).catch(() => null),
        readPosition(connection, terms, agent.publicKey).catch(() => null),
      ]);
      if (!position?.claimed) {
        console.error("[tick] byte reveal failed:", e);
        return readState(runId, origin, {
          error: after?.settled ? "Settled, but the payout did not land. Call reveal again." : "Settlement did not land. Call reveal again.",
        });
      }
    }
    const resolved = open.market;
    return stateOnce(runId, origin, (s) => !s.openRound?.proof.endsWith(resolved));
  });
}
