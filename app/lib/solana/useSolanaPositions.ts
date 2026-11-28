"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import {
  SOLANA, RULES, marketPda, readMarket, decodePosition, positionPda, payout as payoutOf,
  hexBytes, toHex, type Terms,
} from "./program";

/**
 * A trader's Solana positions.
 *
 * The program seeds a market PDA with its terms, so once a
 * window is gone the terms cannot be recovered from the chain alone. They are kept in localStorage
 * when the stake is made, and everything else — whether it settled, which side won, what it pays —
 * is read back from the program, never trusted from storage.
 */
export interface SolanaPosition {
  /** The market PDA, which is also the key. */
  market: string;
  feedIdHex: string;
  symbol: string;
  strike: string;
  expo: number;
  closesAt: number;
  side: "ABOVE" | "BELOW";
  amount: number;
  stakedAt: number;
  signature?: string;
  /** 0 unresolved, 1 above, 2 below, 3 void. Read from the Market account. */
  outcome: number;
  payout: number | null;
  settlePrice: number | null;
  claimed: boolean;
  claimSignature?: string;
}

const KEY = "tick.solana.positions.v1";
const MAX_KEPT = 300;
/** Seconds after the close before the app asks its settler: one more than the settle route's grace,
 *  so a browser clock slightly ahead of the server is not turned away. */
const SETTLE_AFTER_S = 4;
const keyOf = (p: { market: string; side: string }) => `${p.market}-${p.side}`;

const load = (owner: string | null): SolanaPosition[] => {
  if (!owner || typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(`${KEY}.${owner}`);
    return raw ? (JSON.parse(raw) as SolanaPosition[]) : [];
  } catch { return []; }
};

const save = (owner: string, rows: SolanaPosition[]) => {
  try { window.localStorage.setItem(`${KEY}.${owner}`, JSON.stringify(rows.slice(0, MAX_KEPT))); } catch {}
};

export const termsOf = (p: SolanaPosition): Terms => ({
  feedId: hexBytes(p.feedIdHex),
  strike: BigInt(p.strike),
  expo: p.expo,
  closesAt: BigInt(p.closesAt),
});

export function useSolanaPositions(owner: string | null) {
  const [rows, setRows] = useState<SolanaPosition[]>([]);
  const connection = useMemo(() => new Connection(SOLANA.rpc, "confirmed"), []);
  const refreshing = useRef(false);

  useEffect(() => { setRows(load(owner)); }, [owner]);

  /**
   * Every change is applied to what is stored now, never to a copy held from an earlier render. A
   * stake takes seconds and a settlement timer fired much later; writing back the rows either of them
   * started with erased positions made in between, so their results never appeared.
   */
  const write = useCallback((change: (rows: SolanaPosition[]) => SolanaPosition[]) => {
    if (!owner) return;
    const next = change(load(owner));
    save(owner, next);
    setRows(next);
  }, [owner]);

  /** Called the moment a stake is accepted, so the position shows before it settles. */
  const record = useCallback((t: Terms, side: "ABOVE" | "BELOW", amount: number, symbol: string, signature?: string) => {
    if (!owner) return;
    const market = marketPda(t).toBase58();
    const row: SolanaPosition = {
      market,
      feedIdHex: toHex(t.feedId),
      symbol,
      strike: t.strike.toString(),
      expo: t.expo,
      closesAt: Number(t.closesAt),
      side,
      amount,
      stakedAt: Math.floor(Date.now() / 1000),
      signature,
      outcome: 0,
      payout: null,
      settlePrice: null,
      claimed: false,
    };
    // One row per market per side: staking the same side twice adds to the first.
    write((rows) => rows.some((r) => r.market === market && r.side === side)
      ? rows.map((r) => (r.market === market && r.side === side ? { ...r, amount: r.amount + amount, signature: signature ?? r.signature } : r))
      : [row, ...rows]);
  }, [owner, write]);

  /**
   * Nudges the settler for a market that has closed and is still unresolved.
   *
   * Settlement is permissionless and nothing is running in the background to do it, so a position
   * resolves only if somebody asks. The terminal asks once, from a timer, and that timer dies with
   * the tab: stake, close the page, come back, and the position would sit on "Settling" for good.
   * So anyone looking at an unresolved position asks again. The route is idempotent (already
   * settled is a success), so a redundant ask costs nothing; the throttle only keeps a six-second
   * poll from becoming a request storm.
   */
  const nudged = useRef(new Map<string, number>());
  const nudgeSettle = useCallback((r: SolanaPosition) => {
    const at = Date.now();
    if (at < (nudged.current.get(r.market) ?? 0)) return;
    // Held off while this request runs. Anything short of success is asked again in a few seconds.
    nudged.current.set(r.market, at + 30_000);
    const retryIn = (ms: number) => { nudged.current.set(r.market, Date.now() + ms); };
    const retrySoon = () => retryIn(5_000);
    void fetch("/api/solana/settle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feedId: r.feedIdHex, strike: r.strike, expo: r.expo, closesAt: r.closesAt }),
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as { ok?: boolean; waiting?: boolean } | null;
        if (body?.waiting) retryIn(1_000);
        else if (!res.ok || !body?.ok) retrySoon();
      })
      .catch(retrySoon);
  }, []);

  /** Reads the Market and Position accounts for anything unresolved, and fills in what settled. */
  const refresh = useCallback(async () => {
    if (!owner || refreshing.current) return;
    const open = load(owner).filter((r) => r.outcome === 0 || (!r.claimed && r.payout !== 0));
    if (open.length === 0) return;
    // Closed for long enough that the settler's grace period is over.
    const nowS = Math.floor(Date.now() / 1000);
    for (const r of open) if (r.outcome === 0 && nowS >= r.closesAt + SETTLE_AFTER_S) nudgeSettle(r);
    refreshing.current = true;
    try {
      const ownerKey = new PublicKey(owner);
      // Only what the chain says, keyed by position, so it can be merged into whatever is stored by
      // the time the reads return.
      const found = new Map<string, Pick<SolanaPosition, "outcome" | "payout" | "settlePrice" | "claimed">>();
      await Promise.all(open.map(async (r) => {
        if (r.outcome === 0 && nowS < r.closesAt) return;
        const t = termsOf(r);
        const m = await readMarket(connection, t).catch(() => null);
        if (!m || !m.settled) return;

        const outcome = m.void ? 3 : m.aboveWon ? 1 : 2;
        const won = !m.void && ((m.aboveWon && r.side === "ABOVE") || (!m.aboveWon && r.side === "BELOW"));
        const units = BigInt(Math.round(r.amount * 1e6));
        const owed = m.void ? units : won ? payoutOf(m, r.side === "ABOVE", units) : 0n;

        // Whether it has been collected is the Position account's business, not ours.
        const info = await connection.getAccountInfo(positionPda(marketPda(t), ownerKey)).catch(() => null);
        const claimed = info ? decodePosition(info.data).claimed : r.claimed;

        found.set(keyOf(r), { outcome, payout: Number(owed) / 1e6, settlePrice: Number(m.settlePrice) * 10 ** r.expo, claimed });
      }));
      if (found.size) {
        write((latest) => latest.map((r) => {
          const f = found.get(keyOf(r));
          return f ? { ...r, ...f, claimed: r.claimed || f.claimed } : r;
        }));
      }
    } finally {
      refreshing.current = false;
    }
  }, [owner, connection, write, nudgeSettle]);

  // Every two seconds while a window waits on its result. Before a window closes `refresh` reads
  // nothing from the chain for it.
  useEffect(() => {
    if (!owner) return;
    const t = setInterval(() => { void refresh(); }, 2000);
    void refresh();
    return () => clearInterval(t);
  }, [owner, refresh]);

  const markClaimed = useCallback((market: string, signature?: string) => {
    write((rows) => rows.map((r) => (r.market === market ? { ...r, claimed: true, claimSignature: signature } : r)));
  }, [write]);

  const stats = useMemo(() => {
    const settled = rows.filter((r) => r.outcome !== 0);
    const wins = settled.filter((r) => (r.payout ?? 0) > r.amount).length;
    const losses = settled.filter((r) => (r.payout ?? 0) === 0).length;
    const staked = rows.reduce((n, r) => n + r.amount, 0);
    const returned = settled.reduce((n, r) => n + (r.payout ?? 0), 0);
    const open = rows.filter((r) => r.outcome === 0).reduce((n, r) => n + r.amount, 0);
    return { wins, losses, staked, returned, open, net: returned - (staked - open) };
  }, [rows]);

  /** Anything settled, owed something, and not yet collected. */
  const claimable = useMemo(
    () => rows.filter((r) => r.outcome !== 0 && !r.claimed && (r.payout ?? 0) > 0),
    [rows],
  );

  return { rows, record, refresh, markClaimed, stats, claimable, settleWindow: RULES.settleWindowSeconds };
}
