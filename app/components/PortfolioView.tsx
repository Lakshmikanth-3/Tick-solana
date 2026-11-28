"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowSquareOut, Info } from "@phosphor-icons/react";
import { AccountShell } from "@/components/AccountShell";
import { ShareActions } from "@/components/ShareActions";
import { useTickWallet } from "@/lib/useTickWallet";
import { isRefundPending, statusOf, strikeNumber, type Position, type PositionStatus } from "@/lib/positions";
import { useAutoClaim } from "@/lib/solana/useAutoClaim";
import { useSolanaPositions, termsOf } from "@/lib/solana/useSolanaPositions";
import { useSolanaStake } from "@/lib/solana/useSolanaStake";
import { explorerTx } from "@/lib/market";

type Filter = "all" | "wins" | "losses" | "refunds" | "open";

const LABEL: Record<PositionStatus, string> = {
  live: "Live",
  awaiting: "Settling",
  won: "Won",
  lost: "Lost",
  refunded: "Refund",
};

function matches(p: Position, f: Filter): boolean {
  const s = statusOf(p);
  switch (f) {
    case "wins": return s === "won";
    case "losses": return s === "lost";
    case "refunds": return s === "refunded";
    case "open": return s === "live" || s === "awaiting";
    default: return true;
  }
}

export function PortfolioView() {
  const wallet = useTickWallet();
  const { account, status } = wallet;
  const book = useSolanaPositions(account);
  useAutoClaim(book.rows, book.markClaimed);
  const solana = useSolanaStake();
  const [claiming, setClaiming] = useState<string | null>(null);

  // Newest first. The terms are kept locally when the stake is made; every verdict below is read
  // back from the Market account, never trusted from storage.
  const positions = useMemo(
    () => [...book.rows].sort((a, b) => b.stakedAt - a.stakedAt),
    [book.rows],
  );

  const claim = async (p: Position) => {
    setClaiming(p.market);
    const res = await solana.claim(termsOf(p));
    if (res.ok) book.markClaimed(p.market, res.signature);
    await book.refresh();
    setClaiming(null);
    return res;
  };
  const [filter, setFilter] = useState<Filter>("all");
  const [message, setMessage] = useState<string | null>(null);
  const [claimingAll, setClaimingAll] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: positions.length, wins: 0, losses: 0, refunds: 0, open: 0 };
    for (const p of positions) {
      for (const f of ["wins", "losses", "refunds", "open"] as const) if (matches(p, f)) c[f]++;
    }
    return c;
  }, [positions]);

  const stats = useMemo(() => {
    const decided = positions.filter((p) => ["won", "lost"].includes(statusOf(p)));
    const wins = decided.filter((p) => statusOf(p) === "won").length;
    const net = decided.reduce((sum, p) => sum + ((p.payout ?? 0) - p.amount), 0);
    const staked = positions.reduce((sum, p) => sum + p.amount, 0);
    return { wins, losses: decided.length - wins, net, staked, rate: decided.length ? (wins / decided.length) * 100 : null };
  }, [positions]);

  const pendingRefunds = useMemo(() => positions.filter(isRefundPending), [positions]);
  const refundTotal = pendingRefunds.reduce((sum, p) => sum + p.amount, 0);
  const visible = positions.filter((p) => matches(p, filter));

  async function claimOne(p: Position) {
    const res = await claim(p);
    setMessage(res.message);
  }

  async function claimAll() {
    setClaimingAll(true);
    let ok = 0;
    for (const p of pendingRefunds) {
      const res = await claim(p);
      if (!res.ok) { setMessage(res.message); break; }
      ok++;
    }
    if (ok === pendingRefunds.length) setMessage(`Refunded ${ok} stake${ok === 1 ? "" : "s"} to your Tick balance.`);
    setClaimingAll(false);
  }

  function showRefunds() {
    setFilter("refunds");
    listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <AccountShell active="portfolio" wallet={wallet}>
      <section className="page-intro">
        <h1>Portfolio</h1>
        <p>Every stake, and how it ended.</p>
      </section>

      {status === "loading" || status === "no-wallet" ? (
        <div className="page-empty">{status === "no-wallet" ? "Setting up your wallet…" : "Loading your stakes…"}</div>
      ) : status !== "ready" || !account ? (
        <div className="page-empty">Log in to see your stakes.</div>
      ) : (
        <>
          <section className="stat-row" aria-label="Summary">
            <Stat label="Record" value={`${stats.wins}W · ${stats.losses}L`} />
            <Stat label="Win rate" value={stats.rate === null ? "-" : `${stats.rate.toFixed(0)}%`} />
            <Stat
              label="Net result"
              value={`${stats.net >= 0 ? "+" : "−"}${Math.abs(stats.net).toFixed(2)}`}
              tone={stats.net === 0 ? undefined : stats.net > 0 ? "up" : "down"}
            />
            <Stat label="Total staked" value={stats.staked.toFixed(2)} />
          </section>

          <div className="portfolio-share">
            <ShareActions address={account} net={stats.net} compact />
            <small>
              Your <Link href={`/w/${account}`}>public record</Link> shows what the chain says you made. Anyone can open it.
            </small>
          </div>

          {pendingRefunds.length > 0 && (
            <section className="refund-bar" role="status">
              <div>
                <strong>
                  {pendingRefunds.length} refund{pendingRefunds.length === 1 ? "" : "s"} waiting · {refundTotal.toFixed(2)} tUSD
                </strong>
                <span>These markets had no opposing stakes, so they were voided and your money is returned in full.</span>
              </div>
              <div className="refund-actions">
                <button type="button" className="btn-ghost" onClick={showRefunds}>Show them</button>
                <button type="button" className="btn-solid" disabled={claimingAll || claiming !== null} onClick={() => void claimAll()}>
                  {claimingAll ? "Claiming…" : "Claim all"}
                </button>
              </div>
            </section>
          )}

          {message && (
            <div className="page-note" role="status">
              <Info weight="bold" />
              <p>{message}</p>
              <button type="button" onClick={() => setMessage(null)} aria-label="Dismiss">×</button>
            </div>
          )}

          <div ref={listRef} className="filter-row" role="tablist" aria-label="Filter stakes">
            {(
              [
                ["all", "All"],
                ["wins", "Wins"],
                ["losses", "Losses"],
                ["refunds", "Refunds"],
                ["open", "Open"],
              ] as [Filter, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                className={filter === key ? "is-active" : ""}
                onClick={() => setFilter(key)}
              >
                {label}
                <em>{counts[key]}</em>
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <div className="page-empty">
              {positions.length === 0 ? "No stakes yet. Take a side on the market and it will show up here." : "Nothing matches this filter."}
            </div>
          ) : (
            <div className="stake-table" role="table">
              <div className="stake-head" role="row">
                <span>Market</span>
                <span>Side</span>
                <span>Strike</span>
                <span>Settled at</span>
                <span>Staked</span>
                <span>Result</span>
                <span />
              </div>
              {visible.map((p) => {
                const s = statusOf(p);
                const pnl = p.payout === null ? null : p.payout - p.amount;
                const rowKey = `${p.market}-${p.side}`;
                return (
                  <div key={rowKey} className="stake-group">
                  <div className={`stake-row tone-${s}`} role="row">
                    <span className="stake-market">
                      <strong>{p.symbol}</strong>
                      <small>{new Date(p.stakedAt * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })}</small>
                    </span>
                    <span className={p.side === "ABOVE" ? "side-up" : "side-down"}>{p.side}</span>
                    <span className="mono">${fmt(strikeNumber(p))}</span>
                    <span className="mono">{p.settlePrice === null ? "-" : `$${fmt(p.settlePrice)}`}</span>
                    <span className="mono">{p.amount.toFixed(2)}</span>
                    <span className="stake-result">
                      <b className="pill">{LABEL[s]}</b>
                      <span className="mono pnl">
                        {s === "refunded"
                          ? p.claimed ? "returned" : "pending"
                          // A loss is the stake, whether or not the payout has been read back
                          // yet: there is nothing to read, and a blank cell reads as a bug.
                          : s === "lost" ? `−${p.amount.toFixed(2)}`
                          : pnl === null ? "" : `${pnl >= 0 ? "+" : "−"}${Math.abs(pnl).toFixed(2)}`}
                        {s === "won" && p.payout !== null && <small>{p.payout.toFixed(2)} back, profit after the 2% fee</small>}
                        {s === "lost" && <small>your {p.amount.toFixed(2)} stake went to the other side</small>}
                      </span>
                    </span>
                    <span className="stake-actions">
                      {isRefundPending(p) && (
                        <button type="button" className="btn-solid small" disabled={claiming === p.market || claimingAll} onClick={() => void claimOne(p)}>
                          {claiming === p.market ? "Claiming…" : "Claim refund"}
                        </button>
                      )}
                      <Link className="btn-ghost small" href={`/m/${p.market}`}>Proof</Link>
                      {p.signature && (
                        <a href={explorerTx(p.signature)} target="_blank" rel="noreferrer" aria-label="View on the explorer"><ArrowSquareOut /></a>
                      )}
                    </span>
                  </div>
                  </div>
                );
              })}
            </div>
          )}
          <p className="page-foot">History is kept in this browser; every result shown was read back from the Solana program.</p>
        </>
      )}
    </AccountShell>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <strong className={tone ? `is-${tone}` : ""}>{value}</strong>
    </div>
  );
}

function fmt(value: number) {
  const big = Math.abs(value) > 1000;
  return value.toLocaleString("en-US", { minimumFractionDigits: big ? 0 : 2, maximumFractionDigits: big ? 0 : 2 });
}
