"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import type { FeedSpec } from "@/lib/pyth";

/**
 * The terminal chart, drawn with TradingView's Lightweight Charts.
 *
 * Price candles are Pyth's own prices, the numbers these markets settle against: seeded
 * with the last couple of minutes from Hermes' history, then built live from the ticks the
 * terminal already receives.
 */
const FRAMES = [
  { s: 5, label: "5s" },
  { s: 15, label: "15s" },
  { s: 60, label: "1m" },
] as const;

interface Candle { time: UTCTimestamp; open: number; high: number; low: number; close: number }

function css(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const el = document.querySelector(".terminal-shell") ?? document.documentElement;
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}

/** Fold raw price points into candles of `frame` seconds. */
function toCandles(points: { t: number; p: number }[], frame: number): Candle[] {
  const out: Candle[] = [];
  for (const { t, p } of points) {
    const bucket = (Math.floor(t / frame) * frame) as UTCTimestamp;
    const last = out[out.length - 1];
    if (last && last.time === bucket) {
      last.high = Math.max(last.high, p);
      last.low = Math.min(last.low, p);
      last.close = p;
    } else {
      out.push({ time: bucket, open: last ? last.close : p, high: p, low: p, close: p });
      const c = out[out.length - 1];
      c.high = Math.max(c.high, c.open);
      c.low = Math.min(c.low, c.open);
    }
  }
  return out;
}

export function TVChart({
  feed,
  livePrice,
  strike,
  theme,
}: {
  feed: FeedSpec;
  livePrice: number | null;
  strike: number | null;
  theme: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const candles = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const strikeLine = useRef<IPriceLine | null>(null);
  const points = useRef<{ t: number; p: number }[]>([]);
  const [frame, setFrame] = useState<number>(5);
  const frameRef = useRef(frame);
  const [ready, setReady] = useState(false);

  // Build the chart once per theme; series survive asset and timeframe changes.
  useEffect(() => {
    if (!box.current) return;
    const ink = css("--t-ink", "#161a16");
    const dim = css("--t-dim", "#7d8877");
    const line = css("--t-line", "#dde2da");
    const up = css("--t-up", "#16a34a");
    const down = css("--t-down", "#dc2626");

    const c = createChart(box.current, {
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: dim, fontSize: 11, attributionLogo: true },
      grid: { vertLines: { color: line + "55" }, horzLines: { color: line + "55" } },
      rightPriceScale: { borderColor: line },
      // The default 6px bar spacing left two minutes of candles as a sliver of a wide chart.
      timeScale: { borderColor: line, timeVisible: true, secondsVisible: true, rightOffset: 4, barSpacing: 18, minBarSpacing: 4 },
      crosshair: { vertLine: { color: dim, labelBackgroundColor: ink }, horzLine: { color: dim, labelBackgroundColor: ink } },
      localization: { priceFormatter: (v: number) => (v < 1 ? v.toFixed(5) : v.toLocaleString("en-US", { maximumFractionDigits: 2 })) },
    });
    const cs = c.addSeries(CandlestickSeries, {
      upColor: up, downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down,
    });
    chart.current = c;
    candles.current = cs;
    strikeLine.current = null;
    setReady(true);
    return () => {
      c.remove();
      chart.current = null;
      candles.current = null;
      setReady(false);
    };
  }, [theme]);

  // Seed history whenever the asset changes.
  useEffect(() => {
    points.current = [];
    candles.current?.setData([]);
    let off = false;
    void fetch(`/api/price/history?feedId=${feed.id}`)
      .then((r) => r.json())
      .then((b: { points?: { t: number; p: number }[] }) => {
        if (off || !b.points) return;
        // Keep any live ticks that arrived while history was loading.
        const live = points.current;
        points.current = [...b.points, ...live.filter((x) => x.t > (b.points!.at(-1)?.t ?? 0))];
        candles.current?.setData(toCandles(points.current, frameRef.current));
        // Fill the width with what there is; new candles then shift it along.
        chart.current?.timeScale().fitContent();
      })
      .catch(() => {});
    return () => { off = true; };
  }, [feed.id, ready]);

  // Live ticks extend the current candle.
  useEffect(() => {
    if (livePrice === null || !candles.current) return;
    const t = Math.floor(Date.now() / 1000);
    points.current.push({ t, p: livePrice });
    if (points.current.length > 4000) points.current.splice(0, points.current.length - 4000);
    const all = toCandles(points.current, frameRef.current);
    const last = all[all.length - 1];
    if (last) candles.current.update(last);
  }, [livePrice]);

  // Re-bucket everything on a timeframe change.
  useEffect(() => {
    frameRef.current = frame;
    candles.current?.setData(toCandles(points.current, frame));
    chart.current?.timeScale().fitContent();
  }, [frame, ready]);

  // The strike, as a dashed line the candles can be read against.
  useEffect(() => {
    const s = candles.current;
    if (!s) return;
    if (strikeLine.current) { s.removePriceLine(strikeLine.current); strikeLine.current = null; }
    if (strike !== null) {
      strikeLine.current = s.createPriceLine({
        price: strike, color: css("--t-ink", "#161a16"), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "Strike",
      });
    }
  }, [strike, ready]);

  return (
    <div className="tv-chart">
      <div className="tv-frames" role="tablist" aria-label="Candle length">
        {FRAMES.map((f) => (
          <button key={f.s} type="button" role="tab" aria-selected={frame === f.s} className={frame === f.s ? "is-active" : ""} onClick={() => setFrame(f.s)}>
            {f.label}
          </button>
        ))}
      </div>
      <div className="tv-canvas">
        <div ref={box} className="tv-plot" />
      </div>
    </div>
  );
}
