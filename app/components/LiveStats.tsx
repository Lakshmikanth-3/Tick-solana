"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

interface Totals { markets: number; settled: number; traders: number; volume: number; stakes: number }

/**
 * What has actually happened on chain, on the landing page. Every figure is read from the program's
 * accounts, so it is small and honest rather than large and invented; it links to the leaderboard,
 * where each number can be traced to a wallet and each wallet to its markets.
 */
export function LiveStats() {
  const [t, setT] = useState<Totals | null>(null);
  useEffect(() => {
    let off = false;
    fetch("/api/chain/stats")
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => { if (!off && body && typeof body.markets === "number") setT(body); })
      .catch(() => {});
    return () => { off = true; };
  }, []);

  if (!t || t.markets === 0) return null;
  return (
    <p className="landing-live">
      <i aria-hidden="true" /> Live on Solana devnet: <strong>{t.settled}</strong> markets settled ·{" "}
      <strong>{t.volume.toFixed(2)}</strong> tUSD staked · <strong>{t.traders}</strong> traders ·{" "}
      <Link href="/leaderboard">see the leaderboard →</Link>
    </p>
  );
}
