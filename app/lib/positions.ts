"use client";

import type { SolanaPosition } from "@/lib/solana/useSolanaPositions";

/**
 * How a position reads once the window has closed.
 *
 * The program stores the market under a PDA seeded by its terms, so the verdict is a function of
 * the Market account rather than anything kept here: `outcome` and `payout` are filled in by
 * `useSolanaPositions` from the chain, and this module only names what they mean.
 */
export type Position = SolanaPosition;

export type PositionStatus = "live" | "awaiting" | "won" | "lost" | "refunded";

/** The strike as a number, from the feed's own exponent. */
export const strikeNumber = (p: Position): number => Number(BigInt(p.strike)) * 10 ** p.expo;

export function statusOf(p: Position): PositionStatus {
  if (p.outcome === 0) {
    // Closed but not yet settled: anyone may settle it, so this is a wait rather than a result.
    return Math.floor(Date.now() / 1000) >= p.closesAt ? "awaiting" : "live";
  }
  if (p.outcome === 3) return "refunded";
  return (p.payout ?? 0) > 0 ? "won" : "lost";
}

/** A voided market owes the stake back, and nobody has collected it yet. */
export const isRefundPending = (p: Position): boolean =>
  p.outcome === 3 && !p.claimed && (p.payout ?? 0) > 0;

/** Settled, owed something, not yet collected. */
export const isClaimable = (p: Position): boolean =>
  p.outcome !== 0 && !p.claimed && (p.payout ?? 0) > 0;
