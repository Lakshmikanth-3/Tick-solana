/**
 * The market's own rules, independent of any wallet or RPC.
 *
 * These numbers are the program's, repeated here so the UI can draw a market without a round trip.
 * Anything that disagrees with `solana/programs/tick/src/lib.rs` is a bug in this file. It replaces
 * the old `lib/chain/config.ts`, which read the same constants out of an EVM deployment manifest.
 */
import { RULES } from "@/lib/solana/program";
import type { FeedSpec } from "@/lib/pyth";

/** Market windows are aligned to this grid, in seconds. */
export const WINDOW_S = RULES.windowSeconds;
/**
 * How stale the posted price may be when a stake is accepted. THE residual latency-arbitrage
 * window, so it belongs on screen rather than buried in config.
 */
export const ACCEPT_MARGIN_S = RULES.acceptMarginSeconds;
/** Settlement price must be published within this long after close. */
export const SETTLE_TOLERANCE_S = RULES.settleToleranceSeconds;
/** After this long with no settlement price, anyone may void and refund. */
export const SETTLE_WINDOW_S = RULES.settleWindowSeconds;
/** Taken from profit, not from stake. */
export const FEE_BPS = Number(RULES.feeBps);

/** The stake token has six decimals. */
export const USD_DECIMALS = 6;

export const OUTCOME = { unresolved: 0, above: 1, below: 2, void: 3 } as const;
export const OUTCOME_NAMES = ["UNRESOLVED", "ABOVE", "BELOW", "VOID"] as const;

/**
 * Window lengths a market can run for.
 *
 * The program only asks that `closes_at` falls on its 30-second grid and has not passed, so every
 * multiple of 30 is a valid close — a "three minute market" is simply a close three minutes out.
 * Each duration snaps to its OWN grid, so two people choosing the same duration land in the same
 * pool instead of two lonely ones.
 */
export const DURATIONS = [
  { seconds: 30, label: "30s" },
  { seconds: 60, label: "1m" },
  { seconds: 90, label: "1.5m" },
  { seconds: 120, label: "2m" },
  { seconds: 150, label: "2.5m" },
  { seconds: 180, label: "3m" },
  { seconds: 210, label: "3.5m" },
  { seconds: 300, label: "5m" },
] as const;

export type Duration = (typeof DURATIONS)[number];

/**
 * A market, in full. The program stores no terms — `(feed_id, strike, closes_at)` seeds the market
 * PDA — so presenting these and deriving the address proves which market is meant.
 *
 * `feedId` is hex here rather than bytes, because it travels through URLs and React state. The
 * Solana layer takes bytes; `hexBytes` converts at that boundary.
 */
export interface Terms {
  feedId: `0x${string}`;
  strike: bigint;
  expo: number;
  closesAt: bigint;
}

/**
 * The close of the market a given duration is currently running.
 *
 * It is the next boundary of that duration, never the one after: rolling forward would put the
 * market's OPENING instant in the future, and the strike is Pyth's price at that instant, which has
 * not been published yet.
 */
export function closeFor(seconds: number, now = Math.floor(Date.now() / 1000)): number {
  return (Math.floor(now / seconds) + 1) * seconds;
}

export function nextWindowClose(now = Math.floor(Date.now() / 1000), window = WINDOW_S): number {
  return (Math.floor(now / window) + 1) * window;
}

export function windowCloseAfter(nowSeconds: number, windowSeconds: number): bigint {
  return BigInt((Math.floor(nowSeconds / windowSeconds) + 1) * windowSeconds);
}

export function secondsUntil(ts: number, now = Math.floor(Date.now() / 1000)): number {
  return ts - now;
}

/** Rounds a price to the feed's strike grid. */
export function snapStrike(priceInFeedUnits: bigint, step: bigint): bigint {
  const half = step / 2n;
  return ((priceInFeedUnits + half) / step) * step;
}

export function currentTerms(
  feed: FeedSpec,
  livePrice: bigint,
  nowSeconds: number,
  windowSeconds: number,
): Terms {
  return {
    feedId: feed.id,
    strike: snapStrike(livePrice, feed.strikeStep),
    expo: feed.expo,
    closesAt: windowCloseAfter(nowSeconds, windowSeconds),
  };
}

/** Human price from feed units (expo is negative, e.g. -8). */
export function priceToNumber(price: bigint, expo: number): number {
  return Number(price) * 10 ** expo;
}

export function toUsd(raw: bigint): number {
  return Number(raw) / 10 ** USD_DECIMALS;
}

export function fromUsd(amount: number): bigint {
  return BigInt(Math.round(amount * 10 ** USD_DECIMALS));
}

export function fmtUsd(raw: bigint, digits = 2): string {
  return toUsd(raw).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/* ------------------------------------------------------------------ explorer */

export const explorerTx = (sig: string) =>
  `https://explorer.solana.com/tx/${sig}?cluster=devnet`;

export const explorerAddress = (addr: string) =>
  `https://explorer.solana.com/address/${addr}?cluster=devnet`;
