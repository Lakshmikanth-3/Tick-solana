"use client";

import { useEffect, useRef, useState } from "react";
import { FEEDS } from "@/lib/pyth";
import { isFrozen } from "@/lib/marketHours";

/**
 * The running strip across the top.
 *
 * Live Pyth prices for the markets on offer. A US equity outside exchange hours is marked closed
 * rather than shown as if its frozen price were moving. Everything shown is read from
 * /api/price/live; with nothing to show the strip holds its height rather than padding itself with
 * invented cells.
 *
 * The marquee repeats its content and translates by exactly one set's width, which is what makes
 * the loop seamless. It pauses on hover and holds still for reduced motion.
 */
export type TickerMode = "all" | "crypto" | "equity";

interface Price { symbol: string; price: string; expo: number; publishTime: number }

/** Rough width of one cell, for sizing the loop. Only affects how often it wraps. */
const CELL_PX = 160;

const fmt = (raw: string, expo: number) => {
  const v = Number(raw) * 10 ** expo;
  // Sub-dollar assets need more than cents, or DOGE at 0.0852 reads as a flat 0.09.
  const d = v < 1 ? 4 : 2;
  return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
};

export function TickerStrip({ mode = "all" }: { mode?: TickerMode }) {
  const [prices, setPrices] = useState<Price[]>([]);
  const [loaded, setLoaded] = useState(false);
  /** Equities with no fresh publish, decided when each price arrives. */
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const prev = useRef<Map<string, number>>(new Map());
  const [dir, setDir] = useState<Map<string, "up" | "down">>(new Map());

  useEffect(() => {
    let off = false;
    const feeds = FEEDS.filter((f) => mode === "all" || f.kind === mode);

    async function poll() {
      try {
        const res = await fetch(`/api/price/live?ids=${feeds.map((f) => f.id).join(",")}`);
        if (!res.ok) return;
        const body = (await res.json()) as { prices?: Price[] };
        if (off || !body.prices) return;
        setDir((old) => {
          const next = new Map(old);
          for (const p of body.prices!) {
            const value = Number(p.price) * 10 ** p.expo;
            const was = prev.current.get(p.symbol);
            if (was !== undefined && value !== was) next.set(p.symbol, value > was ? "up" : "down");
            prev.current.set(p.symbol, value);
          }
          return next;
        });
        setPrices(body.prices);
        setClosed(new Set(body.prices.filter((p) => FEEDS.find((f) => f.symbol === p.symbol)?.kind === "equity" && isFrozen(p.publishTime)).map((p) => p.symbol)));
        setLoaded(true);
      } catch { /* a dropped poll keeps the last prices on screen */ }
    }

    void poll();
    const timer = setInterval(poll, 1500);
    return () => {
      off = true;
      clearInterval(timer);
    };
  }, [mode]);

  const count = prices.length;

  // The strip keeps its height from the first paint. Returning null until data arrives
  // would shift the whole page down by its height the moment it did.
  if (!loaded || count === 0) {
    return <div className="ticker-strip is-waiting" aria-hidden="true" />;
  }

  const cells = prices.map((p) => {
    const shut = closed.has(p.symbol);
    return (
      <span className={`tick-cell ${shut ? "is-closed" : ""}`} key={`p-${p.symbol}`}>
        <b>{p.symbol}</b>
        <em className={!shut && dir.get(p.symbol) ? `is-${dir.get(p.symbol)}` : ""}>${fmt(p.price, p.expo)}</em>
        {shut && <small>closed</small>}
      </span>
    );
  });

  // A marquee only loops seamlessly while its content is wider than the screen, so the
  // set is repeated until it comfortably outruns a wide viewport, and the track shifts by
  // exactly one set's width (100/reps of the whole track).
  const reps = Math.min(8, Math.max(2, Math.ceil(2400 / Math.max(1, count * CELL_PX))));
  const sets = Array.from({ length: reps });

  return (
    <div className="ticker-strip" aria-label="Live prices">
      <div
        className="ticker-track"
        style={{
          ["--shift" as string]: `-${100 / reps}%`,
          ["--dur" as string]: `${Math.max(12, (count * CELL_PX) / 55)}s`,
        }}
      >
        {sets.map((_, i) => (
          <div className="ticker-run" key={i} aria-hidden={i > 0 || undefined}>
            {cells}
          </div>
        ))}
      </div>
    </div>
  );
}
