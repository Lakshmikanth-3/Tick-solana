"use client";

import { useEffect, useState } from "react";
import type { ByteState } from "@/lib/server/byte";

/**
 * The spectator screen for an agent's run: embedded by the arena while it streams, so it needs no
 * login, has no controls, starts by itself, and keeps polling even when the tab is not focused.
 */
export function ByteWatch({ run }: { run: string }) {
  const [s, setS] = useState<ByteState | null>(null);
  const [now, setNow] = useState(0);
  const [syncedAt, setSyncedAt] = useState(0);

  useEffect(() => {
    let off = false;
    async function poll() {
      try {
        const res = await fetch(`/api/byte/watch?run=${run}`, { cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as ByteState;
        if (!off) { setS(body); setSyncedAt(Date.now()); }
      } catch { /* keep the last frame */ }
    }
    void poll();
    const a = setInterval(poll, 3000);
    const b = setInterval(() => setNow(Date.now()), 500);
    return () => { off = true; clearInterval(a); clearInterval(b); };
  }, [run]);

  if (!s) return <main className="watch"><p className="watch-wait">Loading the run…</p></main>;

  const left = s.openRound ? Math.max(0, s.openRound.secondsLeft - Math.floor(Math.max(0, now - syncedAt) / 1000)) : 0;
  const open = s.openRound;
  const winning = open && s.priceNow !== null ? (s.priceNow > open.strike) === (open.side === "ABOVE") : null;

  return (
    <main className="watch">
      <header>
        <strong>tick<i>.</i></strong>
        <span>Round {s.round} of {s.totalRounds}</span>
        <span className="watch-chip">Solana devnet</span>
      </header>

      <section className="watch-price">
        <span>{s.market}</span>
        <b>{s.priceNow === null ? "–" : `$${s.priceNow.toFixed(4)}`}</b>
      </section>

      {open ? (
        <section className={`watch-call ${open.side === "ABOVE" ? "is-above" : "is-below"}`}>
          <p>The agent called <strong>{open.side}</strong> ${open.strike.toFixed(4)}</p>
          <div className="watch-clock">{left > 0 ? <>{left}<small>s</small></> : "Settling…"}</div>
          {winning !== null && <p className={winning ? "is-up" : "is-down"}>{winning ? "Winning right now" : "Behind right now"}</p>}
        </section>
      ) : (
        <section className="watch-call">
          {s.status === "over" ? (
            <>
              <p>Run over</p>
              <div className="watch-clock">{s.score >= 0 ? "+" : ""}{s.score.toFixed(2)}<small> tUSD</small></div>
            </>
          ) : (
            <>
              <p>Waiting for the agent&apos;s call</p>
              <div className="watch-clock">ABOVE <small>or</small> BELOW</div>
            </>
          )}
        </section>
      )}

      {s.lastRound && (
        <p className="watch-last">
          Last round: {s.lastRound.side} ${s.lastRound.strike.toFixed(4)}
          {s.lastRound.settledAt !== null && <> → settled ${s.lastRound.settledAt.toFixed(4)}</>}
          {" "}<strong className={s.lastRound.result === "won" ? "is-up" : "is-down"}>{s.lastRound.result.toUpperCase()}</strong>
          {" · "}<a href={s.lastRound.proof} target="_blank" rel="noreferrer">on-chain proof</a>
        </p>
      )}

      <footer>
        <div><span>Balance</span><b>{s.balance.toFixed(2)}</b></div>
        <div><span>Score</span><b className={s.score > 0 ? "is-up" : s.score < 0 ? "is-down" : ""}>{s.score >= 0 ? "+" : ""}{s.score.toFixed(2)}</b></div>
        <div><span>Record</span><b>{s.wins}W · {s.losses}L</b></div>
        <div className="watch-dots" aria-label="Rounds">
          {Array.from({ length: s.totalRounds }, (_, i) => (
            <i key={i} className={s.history[i] ? `is-${s.history[i]}` : open && i === s.history.length ? "is-open" : ""} />
          ))}
        </div>
      </footer>
    </main>
  );
}
