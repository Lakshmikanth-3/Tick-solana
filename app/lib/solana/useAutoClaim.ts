"use client";

import { useEffect } from "react";
import { useSolanaStake } from "@/lib/solana/useSolanaStake";
import { termsOf, type SolanaPosition } from "@/lib/solana/useSolanaPositions";

const RETRY_MS = 15_000;
const MAX_TRIES = 5;
/** Shared by every screen, so moving between pages never sends the same claim twice at once. */
const tried = new Map<string, { at: number; count: number }>();

/**
 * Collects what a settled market owes, without the trader having to ask.
 *
 * The program pays nobody by itself: each winner (or refunded trader) sends `claim`. A guest key and
 * Privy's embedded wallet sign silently, so this is invisible; an external wallet asks for approval.
 * It has its own signer state, so claiming never disables the stake buttons.
 */
export function useAutoClaim(
  rows: SolanaPosition[],
  markClaimed: (market: string, signature?: string) => void,
) {
  const { claim, address } = useSolanaStake();

  useEffect(() => {
    if (!address) return;
    const due = rows.find((r) => {
      if (r.outcome === 0 || r.claimed || !((r.payout ?? 0) > 0)) return false;
      const t = tried.get(r.market);
      return !t || (t.count < MAX_TRIES && Date.now() - t.at >= RETRY_MS);
    });
    if (!due) return;
    tried.set(due.market, { at: Date.now(), count: (tried.get(due.market)?.count ?? 0) + 1 });
    void claim(termsOf(due)).then((res) => {
      if (res.ok) markClaimed(due.market, res.signature);
    });
  }, [rows, address, claim, markClaimed]);
}
