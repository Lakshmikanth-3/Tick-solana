import Link from "next/link";
import { PublicShell } from "@/components/PublicShell";
import { leaderboard, marketStats, type Leaderboard, type MarketStats } from "@/lib/server/chain";
import { SOLANA } from "@/lib/solana/program";
import { explorer, short, signed, tokens } from "@/lib/format";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = { title: "Leaderboard | Tick" };

/**
 * Who is up, read from the program. Every row is a sum over that wallet's Position accounts and the
 * Market accounts they point at, so any row can be checked by opening the wallet's page.
 */
export default async function LeaderboardPage() {
  let data: Leaderboard | null = null;
  let error: string | null = null;
  let stats: MarketStats | null = null;
  try {
    [data, stats] = await Promise.all([leaderboard(), marketStats()]);
  } catch (e) {
    error = (e as Error).message;
  }

  return (
    <PublicShell active="leaderboard">
      <section className="page-intro">
        <h1>Leaderboard</h1>
        <p>
          Realised results on settled markets, read live from the{" "}
          <a href={explorer("address", SOLANA.programId.toBase58())} target="_blank" rel="noreferrer">Tick program</a>{" "}
          on Solana devnet. No database: every number below is recomputed from on-chain accounts.
        </p>
      </section>

      {error || !data ? (
        <div className="page-empty">The chain could not be read just now ({error ?? "no data"}). Reload in a moment.</div>
      ) : (
        <>
          <section className="stat-row" aria-label="Totals">
            <div className="stat"><span>Markets</span><strong>{data.totals.markets}</strong></div>
            <div className="stat"><span>Settled</span><strong>{data.totals.settled}</strong></div>
            <div className="stat"><span>Traders</span><strong>{data.totals.traders}</strong></div>
            <div className="stat"><span>Volume</span><strong>{tokens(data.totals.volume)} tUSD</strong></div>
          </section>

          {data.rows.length === 0 ? (
            <div className="page-empty">No settled markets yet. Be the first on the board.</div>
          ) : (
            <div className="chain-table" role="table" style={{ ["--cols" as string]: "48px 1.6fr 1fr 0.8fr 1fr 0.7fr" }}>
              <div className="chain-head" role="row">
                <span>#</span><span>Trader</span><span>Net</span><span>W · L</span><span>Volume</span><span>Markets</span>
              </div>
              {data.rows.map((r, i) => (
                <div className="chain-row" role="row" key={r.owner}>
                  <span className="mono">{i + 1}</span>
                  <span>
                    <Link href={`/w/${r.owner}`} className="mono">{short(r.owner)}</Link>
                    {r.isHouse && <em className="chain-badge" title="The server's wallet, which takes the other side of a lone stake so a solo trader still gets a real result.">demo liquidity</em>}
                  </span>
                  <span className={`mono ${r.net > 0 ? "is-up" : r.net < 0 ? "is-down" : ""}`}>{signed(r.net)}</span>
                  <span className="mono">{r.wins} · {r.losses}</span>
                  <span className="mono">{tokens(r.volume)}</span>
                  <span className="mono">{r.markets}</span>
                </div>
              ))}
            </div>
          )}
          <p className="page-foot">Refreshed every few seconds. Voided markets refund in full and count as neither a win nor a loss.</p>

          {stats && stats.settled > 0 && (
            <section className="proof-block" aria-label="Market fairness">
              <h2>Is the market fair? Every market, counted from chain</h2>
              <div className="stat-row">
                <div className="stat"><span>ABOVE won</span><strong>{stats.aboveWins} · {Math.round((stats.aboveWins / stats.settled) * 100)}%</strong></div>
                <div className="stat"><span>BELOW won</span><strong>{stats.belowWins} · {Math.round((stats.belowWins / stats.settled) * 100)}%</strong></div>
                <div className="stat"><span>Voided and refunded</span><strong>{stats.voided}</strong></div>
                <div className="stat"><span>Largest pot</span><strong>{tokens(stats.biggestPot)}</strong></div>
              </div>
              <p className="page-note-plain">
                A fair 30-second market should drift towards an even split as the count grows. With {stats.settled} settled
                market{stats.settled === 1 ? "" : "s"} the sample is {stats.settled < 100 ? "still small, so read the percentages as a count, not a verdict" : "large enough to be worth reading"}.
              </p>
              <div className="stat-row">
                <div className="stat"><span>Fees charged</span><strong>{tokens(stats.fees)}</strong></div>
                <div className="stat"><span>Paid to settlers</span><strong>{tokens(stats.bounties)}</strong></div>
                <div className="stat"><span>Stranded in vaults</span><strong>{tokens(stats.stranded)}</strong></div>
              </div>
              <p className="page-note-plain">
                Stranded is the half of each fee the deployed program has no instruction to move: a known limitation, with a fix proposed for v2.
              </p>
              <div className="chain-table" role="table" style={{ ["--cols" as string]: "1.4fr 1fr 1fr 1fr 1fr" }}>
                <div className="chain-head" role="row"><span>Feed</span><span>Markets</span><span>ABOVE won</span><span>BELOW won</span><span>Volume</span></div>
                {stats.byFeed.map((f) => (
                  <div className="chain-row" role="row" key={f.symbol}>
                    <span><strong>{f.symbol}</strong></span>
                    <span className="mono">{f.markets}</span>
                    <span className="mono">{f.aboveWins}</span>
                    <span className="mono">{f.belowWins}</span>
                    <span className="mono">{tokens(f.volume)}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </PublicShell>
  );
}
