import { Connection, Keypair, PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import {
  SOLANA, RULES, MARKET_SIZE, POSITION_SIZE, POSITION_OWNER_OFFSET, POSITION_MARKET_OFFSET,
  decodeMarketAccount, decodePositionAccount, payout, priceAccount, hexBytes,
  type MarketAccount, type PositionAccount,
} from "@/lib/solana/program";
import { feedById } from "@/lib/pyth";

/**
 * Everything the public pages show, read straight from the program's accounts.
 *
 * There is no database and no indexer: a market, a position and its outcome are all on chain, so
 * anyone can recompute every number here from public data. `getProgramAccounts` with a size and a
 * memcmp filter is enough at devnet volume; at mainnet volume this is the read that would move to an
 * indexer, and nothing above it would change.
 *
 * Only the current stake mint counts. The program has also held markets in an earlier test token,
 * and adding those to a total would mix two units that are not the same thing.
 */

const connection = new Connection(SOLANA.rpc, "confirmed");
const MINT = SOLANA.mint.toBase58();
const toTokens = (units: bigint) => Number(units) / 1e6;

/* ------------------------------------------------------------------ a small cache */

const cache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 500) cache.delete(cache.keys().next().value as string);
  return value;
}

/* ------------------------------------------------------------------ raw reads */

async function positionsWhere(filters: { memcmp: { offset: number; bytes: string } }[]): Promise<PositionAccount[]> {
  const rows = await connection.getProgramAccounts(SOLANA.programId, {
    filters: [{ dataSize: POSITION_SIZE }, ...filters],
  });
  return rows.map((r) => decodePositionAccount(r.pubkey, r.account.data)).filter((p): p is PositionAccount => p !== null);
}

async function marketsByAddress(addresses: string[]): Promise<Map<string, MarketAccount>> {
  const out = new Map<string, MarketAccount>();
  const unique = [...new Set(addresses)];
  for (let i = 0; i < unique.length; i += 100) {
    const keys = unique.slice(i, i + 100).map((a) => new PublicKey(a));
    const infos = await connection.getMultipleAccountsInfo(keys);
    infos.forEach((info, j) => {
      const m = info ? decodeMarketAccount(keys[j], info.data) : null;
      if (m) out.set(m.address, m);
    });
  }
  return out;
}

async function allMarkets(): Promise<MarketAccount[]> {
  const rows = await connection.getProgramAccounts(SOLANA.programId, { filters: [{ dataSize: MARKET_SIZE }] });
  return rows.map((r) => decodeMarketAccount(r.pubkey, r.account.data)).filter((m): m is MarketAccount => m !== null);
}

/* ------------------------------------------------------------------ views */

export type Outcome = "open" | "settling" | "won" | "lost" | "void";

export interface PositionView {
  position: string;
  market: string;
  owner: string;
  symbol: string;
  side: "ABOVE" | "BELOW";
  stake: number;
  strike: number;
  closesAt: number;
  settlePrice: number | null;
  outcome: Outcome;
  /** What this side is owed, by the program's own arithmetic. Null while unresolved. */
  payout: number | null;
  pnl: number | null;
  claimed: boolean;
}

const symbolOf = (feedIdHex: string) => feedById(`0x${feedIdHex}`)?.symbol ?? `${feedIdHex.slice(0, 6)}…`;

/**
 * A position can hold both sides of one market, so it becomes one view per side that has a stake.
 * The two add up to what `claim` pays: the winning side's payout, or both stakes back on a void.
 */
function viewsOf(p: PositionAccount, m: MarketAccount, nowS: number): PositionView[] {
  const sides: ["ABOVE" | "BELOW", bigint][] = [["ABOVE", p.above], ["BELOW", p.below]];
  return sides.filter(([, units]) => units > 0n).map(([side, units]) => {
    const isAbove = side === "ABOVE";
    let outcome: Outcome;
    let owed: bigint | null = null;
    if (!m.settled) outcome = nowS < m.closesAt ? "open" : "settling";
    else if (m.void) { outcome = "void"; owed = units; }
    else if (m.aboveWon === isAbove) { outcome = "won"; owed = payout(m, isAbove, units); }
    else { outcome = "lost"; owed = 0n; }
    const stake = toTokens(units);
    const due = owed === null ? null : toTokens(owed);
    return {
      position: p.address,
      market: m.address,
      owner: p.owner,
      symbol: symbolOf(m.feedId),
      side,
      stake,
      strike: Number(m.strike) * 10 ** m.expo,
      closesAt: m.closesAt,
      settlePrice: m.settled && !m.void ? Number(m.settlePrice) * 10 ** m.expo : null,
      outcome,
      payout: due,
      pnl: due === null ? null : due - stake,
      claimed: p.claimed,
    };
  });
}

/** The server's own keypair is a trader too (it seeds demo liquidity), and is labelled as such. */
export function housePubkey(): string | null {
  const raw = process.env.SOLANA_TREASURY_SK?.trim();
  if (!raw) return null;
  try {
    const bytes = raw.startsWith("[") ? Uint8Array.from(JSON.parse(raw)) : Uint8Array.from(Buffer.from(raw, "base64"));
    return Keypair.fromSecretKey(bytes).publicKey.toBase58();
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ uncached, for a game in progress */

/** One wallet's positions as they are on chain this moment. The agent game reads its state from this. */
export async function freshViews(owner: string): Promise<PositionView[]> {
  const positions = await positionsWhere([{ memcmp: { offset: POSITION_OWNER_OFFSET, bytes: owner } }]);
  const markets = await marketsByAddress(positions.map((p) => p.market));
  const nowS = Math.floor(Date.now() / 1000);
  return positions.flatMap((p) => { const m = markets.get(p.market); return m && m.mint === MINT ? viewsOf(p, m, nowS) : []; });
}

/* ------------------------------------------------------------------ is the market fair? */

export interface MarketStats {
  settled: number;
  voided: number;
  open: number;
  aboveWins: number;
  belowWins: number;
  volume: number;
  biggestPot: number;
  /** Of settled, non-void markets. */
  fees: number;
  bounties: number;
  stranded: number;
  byFeed: { symbol: string; markets: number; aboveWins: number; belowWins: number; volume: number }[];
}

/** Totals a sceptic would ask for, computed from every Market account in the current stake token. */
export function marketStats(): Promise<MarketStats> {
  return cached("stats", 15_000, async () => {
    const markets = (await allMarkets()).filter((m) => m.mint === MINT);
    const decided = markets.filter((m) => m.settled && !m.void);
    const bountyOf = (fee: bigint) => { const b = (fee * 5000n) / 10_000n; return b < 2_000_000n ? b : 2_000_000n; };
    const feeds = new Map<string, MarketStats["byFeed"][number]>();
    for (const m of markets) {
      const symbol = symbolOf(m.feedId);
      const row = feeds.get(symbol) ?? { symbol, markets: 0, aboveWins: 0, belowWins: 0, volume: 0 };
      row.markets++;
      row.volume += toTokens(m.poolAbove + m.poolBelow);
      if (m.settled && !m.void) m.aboveWon ? row.aboveWins++ : row.belowWins++;
      feeds.set(symbol, row);
    }
    return {
      settled: decided.length,
      voided: markets.filter((m) => m.settled && m.void).length,
      open: markets.filter((m) => !m.settled).length,
      aboveWins: decided.filter((m) => m.aboveWon).length,
      belowWins: decided.filter((m) => !m.aboveWon).length,
      volume: markets.reduce((n, m) => n + toTokens(m.poolAbove + m.poolBelow), 0),
      biggestPot: markets.reduce((n, m) => Math.max(n, toTokens(m.poolAbove + m.poolBelow)), 0),
      fees: decided.reduce((n, m) => n + toTokens(m.fee), 0),
      bounties: decided.reduce((n, m) => n + toTokens(bountyOf(m.fee)), 0),
      stranded: decided.reduce((n, m) => n + toTokens(m.fee - bountyOf(m.fee)), 0),
      byFeed: [...feeds.values()].sort((a, b) => b.markets - a.markets),
    };
  });
}

/* ------------------------------------------------------------------ wallet */

export interface WalletSummary {
  owner: string;
  isHouse: boolean;
  positions: PositionView[];
  stats: { wins: number; losses: number; voids: number; open: number; staked: number; net: number; winRate: number | null };
}

export function walletSummary(owner: string): Promise<WalletSummary> {
  return cached(`wallet:${owner}`, 8_000, async () => {
    const positions = await positionsWhere([{ memcmp: { offset: POSITION_OWNER_OFFSET, bytes: owner } }]);
    const markets = await marketsByAddress(positions.map((p) => p.market));
    const nowS = Math.floor(Date.now() / 1000);
    const views = positions
      .flatMap((p) => { const m = markets.get(p.market); return m && m.mint === MINT ? viewsOf(p, m, nowS) : []; })
      .sort((a, b) => b.closesAt - a.closesAt);
    const decided = views.filter((v) => v.outcome === "won" || v.outcome === "lost");
    const wins = decided.filter((v) => v.outcome === "won").length;
    return {
      owner,
      isHouse: owner === housePubkey(),
      positions: views,
      stats: {
        wins,
        losses: decided.length - wins,
        voids: views.filter((v) => v.outcome === "void").length,
        open: views.filter((v) => v.outcome === "open" || v.outcome === "settling").length,
        staked: views.reduce((n, v) => n + v.stake, 0),
        net: decided.reduce((n, v) => n + (v.pnl ?? 0), 0),
        winRate: decided.length ? wins / decided.length : null,
      },
    };
  });
}

/* ------------------------------------------------------------------ leaderboard */

export interface LeaderRow { rank: number; owner: string; isHouse: boolean; net: number; wins: number; losses: number; volume: number; markets: number }
export interface Leaderboard {
  rows: LeaderRow[];
  totals: { markets: number; settled: number; traders: number; volume: number; stakes: number };
}

export function leaderboard(): Promise<Leaderboard> {
  return cached("leaderboard", 15_000, async () => {
    const [markets, positions] = await Promise.all([allMarkets(), positionsWhere([])]);
    const byAddress = new Map(markets.filter((m) => m.mint === MINT).map((m) => [m.address, m]));
    const nowS = Math.floor(Date.now() / 1000);
    const house = housePubkey();
    const rows = new Map<string, Omit<LeaderRow, "rank"> & { marketSet: Set<string> }>();
    let stakes = 0;
    for (const p of positions) {
      const m = byAddress.get(p.market);
      if (!m) continue;
      const row = rows.get(p.owner) ?? { owner: p.owner, isHouse: p.owner === house, net: 0, wins: 0, losses: 0, volume: 0, markets: 0, marketSet: new Set() };
      for (const v of viewsOf(p, m, nowS)) {
        stakes++;
        row.volume += v.stake;
        if (v.outcome === "won") { row.wins++; row.net += v.pnl ?? 0; }
        if (v.outcome === "lost") { row.losses++; row.net += v.pnl ?? 0; }
      }
      row.marketSet.add(m.address);
      row.markets = row.marketSet.size;
      rows.set(p.owner, row);
    }
    const ranked = [...rows.values()]
      .map(({ marketSet: _unused, ...r }) => r)
      .sort((a, b) => b.net - a.net || b.volume - a.volume)
      .map((r, i) => ({ ...r, rank: i + 1 }));
    // The top 50, plus the demo liquidity wallet wherever it stands: it is disclosed, so it is shown.
    const list = ranked.filter((r) => r.rank <= 50 || r.isHouse);
    const live = [...byAddress.values()];
    return {
      rows: list,
      totals: {
        markets: live.length,
        settled: live.filter((m) => m.settled).length,
        traders: rows.size,
        volume: live.reduce((n, m) => n + toTokens(m.poolAbove + m.poolBelow), 0),
        stakes,
      },
    };
  });
}

/* ------------------------------------------------------------------ one market, with its evidence */

export interface Activity {
  signature: string;
  kind: "stake" | "settle" | "claim" | "other";
  by: string | null;
  at: number | null;
  ok: boolean;
  /** For a settle: the price account it read, so the settlement price can be checked. */
  priceAccount?: string;
}

export interface MarketProof {
  market: MarketAccount & { symbol: string; strikeNumber: number; settlePriceNumber: number | null };
  positions: PositionView[];
  activity: Activity[];
  math: {
    winningPool: number; losingPool: number; fee: number; bounty: number; distributed: number;
    /** The part of the fee that is neither paid out nor withdrawable. See Known limitations. */
    stranded: number;
  } | null;
  /** The settlement price account, decoded, when it is a posted update rather than the live feed. */
  settlementPrice: { account: string; price: number; publishTime: number; offBySeconds: number; sponsored: boolean } | null;
}

function kindOf(tx: ParsedTransactionWithMeta): Activity["kind"] {
  const logs = tx.meta?.logMessages ?? [];
  if (logs.some((l) => l.includes("Instruction: Stake"))) return "stake";
  if (logs.some((l) => l.includes("Instruction: Settle"))) return "settle";
  if (logs.some((l) => l.includes("Instruction: Claim"))) return "claim";
  return "other";
}

/** Account `index` of the first Tick instruction in a transaction, in instruction order. */
function tickAccount(tx: ParsedTransactionWithMeta, index: number): string | undefined {
  for (const ix of tx.transaction.message.instructions) {
    if (ix.programId.equals(SOLANA.programId) && "accounts" in ix) return ix.accounts[index]?.toBase58();
  }
  return undefined;
}

export function marketProof(address: string): Promise<MarketProof | null> {
  return cached(`market:${address}`, 10_000, async () => {
    const key = new PublicKey(address);
    const info = await connection.getAccountInfo(key);
    const m = info ? decodeMarketAccount(key, info.data) : null;
    if (!m) return null;

    const nowS = Math.floor(Date.now() / 1000);
    const positions = (await positionsWhere([{ memcmp: { offset: POSITION_MARKET_OFFSET, bytes: address } }]))
      .flatMap((p) => viewsOf(p, m, nowS));

    const sigs = await connection.getSignaturesForAddress(key, { limit: 40 });
    const txs = sigs.length
      ? await connection.getParsedTransactions(sigs.map((s) => s.signature), { maxSupportedTransactionVersion: 0 })
      : [];
    // Matched by signature, never by position: a JSON-RPC batch is answered in whatever order the
    // node likes, and pairing by index attributed one trader's stake to another.
    const bySignature = new Map<string, ParsedTransactionWithMeta>();
    for (const tx of txs) if (tx) bySignature.set(tx.transaction.signatures[0], tx);
    const activity: Activity[] = sigs.map((s) => {
      const tx = bySignature.get(s.signature);
      const kind = tx ? kindOf(tx) : "other";
      return {
        signature: s.signature,
        kind,
        by: tx?.transaction.message.accountKeys[0]?.pubkey.toBase58() ?? null,
        at: s.blockTime ?? null,
        ok: s.err === null,
        // settle(settler, market, vault, settler_tokens, price_update, token_program)
        priceAccount: tx && kind === "settle" ? tickAccount(tx, 4) : undefined,
      };
    }).reverse();

    let math: MarketProof["math"] = null;
    if (m.settled && !m.void) {
      const winning = m.aboveWon ? m.poolAbove : m.poolBelow;
      const losing = m.aboveWon ? m.poolBelow : m.poolAbove;
      const fee = m.fee;
      const bounty = (() => { const b = (fee * 5000n) / 10_000n; return b < 2_000_000n ? b : 2_000_000n; })();
      const distributed = winning + losing - fee;
      math = {
        winningPool: toTokens(winning),
        losingPool: toTokens(losing),
        fee: toTokens(fee),
        bounty: toTokens(bounty),
        distributed: toTokens(distributed),
        stranded: toTokens(fee - bounty),
      };
    }

    // The price account the settlement read. A posted update keeps its contents, so its publish time
    // can be checked against the close; the sponsored feed account has moved on since.
    let settlementPrice: MarketProof["settlementPrice"] = null;
    const settleTx = activity.find((a) => a.kind === "settle" && a.ok && a.priceAccount);
    if (settleTx?.priceAccount) {
      const sponsored = settleTx.priceAccount === priceAccount(hexBytes(m.feedId)).toBase58();
      const acc = await connection.getAccountInfo(new PublicKey(settleTx.priceAccount)).catch(() => null);
      if (acc && acc.data.length > 100) {
        const v = new DataView(acc.data.buffer, acc.data.byteOffset, acc.data.byteLength);
        const o = 40 + (v.getUint8(40) === 1 ? 1 : 2);
        const publishTime = Number(v.getBigInt64(o + 52, true));
        settlementPrice = {
          account: settleTx.priceAccount,
          price: Number(v.getBigInt64(o + 32, true)) * 10 ** v.getInt32(o + 48, true),
          publishTime,
          offBySeconds: publishTime - m.closesAt,
          sponsored,
        };
      }
    }

    return {
      market: {
        ...m,
        symbol: symbolOf(m.feedId),
        strikeNumber: Number(m.strike) * 10 ** m.expo,
        settlePriceNumber: m.settled && !m.void ? Number(m.settlePrice) * 10 ** m.expo : null,
      },
      positions,
      activity,
      math,
      settlementPrice,
    };
  });
}

export const SETTLE_TOLERANCE = RULES.settleToleranceSeconds;
