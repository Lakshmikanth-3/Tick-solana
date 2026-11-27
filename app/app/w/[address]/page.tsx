import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicKey } from "@solana/web3.js";
import { PublicShell } from "@/components/PublicShell";
import { ShareActions } from "@/components/ShareActions";
import { walletSummary, type WalletSummary } from "@/lib/server/chain";
import { explorer, price, short, signed, tokens, when } from "@/lib/format";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const isAddress = (s: string) => {
  try { return new PublicKey(s).toBase58() === s; } catch { return false; }
};

export async function generateMetadata({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  if (!isAddress(address)) return { title: "Wallet | Tick" };
  try {
    const s = await walletSummary(address);
    return {
      title: `${short(address)}: ${signed(s.stats.net)} tUSD | Tick`,
      description: `${s.stats.wins}W · ${s.stats.losses}L on thirty-second markets settled on Solana. Every result is on chain.`,
    };
  } catch {
    return { title: `${short(address)} | Tick` };
  }
}

const LABEL = { open: "Live", settling: "Settling", won: "Won", lost: "Lost", void: "Refunded" } as const;

/**
 * A trader's record, read from the chain. This is the page a shared result points at, so it needs no
 * login and makes no claim the chain does not: each row links to the market's own proof page.
 */
export default async function WalletPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  if (!isAddress(address)) notFound();

  let s: WalletSummary | null = null;
  let error: string | null = null;
  try {
    s = await walletSummary(address);
  } catch (e) {
    error = (e as Error).message;
  }

  return (
    <PublicShell>
      <section className="page-intro">
        <h1 className="mono">{short(address, 6)}</h1>
        <p>
          A record read from Solana, not from our server.{" "}
          <a href={explorer("address", address)} target="_blank" rel="noreferrer">Open the wallet on Solana Explorer</a>.
          {s?.isHouse && <> This is the app&apos;s <strong>demo liquidity</strong> wallet: it takes the other side of a lone stake so a solo trader still gets a real result.</>}
        </p>
      </section>

      {error || !s ? (
        <div className="page-empty">The chain could not be read just now ({error ?? "no data"}). Reload in a moment.</div>
      ) : (
        <>
          <section className="stat-row" aria-label="Summary">
            <div className="stat"><span>Record</span><strong>{s.stats.wins}W · {s.stats.losses}L</strong></div>
            <div className="stat"><span>Win rate</span><strong>{s.stats.winRate === null ? "–" : `${Math.round(s.stats.winRate * 100)}%`}</strong></div>
            <div className="stat"><span>Net</span><strong className={s.stats.net > 0 ? "is-up" : s.stats.net < 0 ? "is-down" : ""}>{signed(s.stats.net)}</strong></div>
            <div className="stat"><span>Staked</span><strong>{tokens(s.stats.staked)}</strong></div>
          </section>

          <div className="portfolio-share">
            <ShareActions address={address} net={s.stats.net} compact />
          </div>

          {s.positions.length === 0 ? (
            <div className="page-empty">No stakes from this wallet yet.</div>
          ) : (
            <div className="chain-table" role="table" style={{ ["--cols" as string]: "1.3fr 0.7fr 1fr 1fr 0.8fr 1fr 0.6fr" }}>
              <div className="chain-head" role="row">
                <span>Market</span><span>Side</span><span>Strike</span><span>Settled at</span><span>Stake</span><span>Result</span><span />
              </div>
              {s.positions.map((p) => (
                <div className={`chain-row tone-${p.outcome}`} role="row" key={`${p.position}-${p.side}`}>
                  <span><strong>{p.symbol}</strong><small>{when(p.closesAt)}</small></span>
                  <span className={p.side === "ABOVE" ? "side-up" : "side-down"}>{p.side}</span>
                  <span className="mono">${price(p.strike)}</span>
                  <span className="mono">{p.settlePrice === null ? "–" : `$${price(p.settlePrice)}`}</span>
                  <span className="mono">{tokens(p.stake)}</span>
                  <span>
                    <b className="pill">{LABEL[p.outcome]}</b>{" "}
                    {p.pnl !== null && p.outcome !== "void" && <span className="mono">{signed(p.pnl)}</span>}
                  </span>
                  <span><Link href={`/m/${p.market}`}>Proof</Link></span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </PublicShell>
  );
}
