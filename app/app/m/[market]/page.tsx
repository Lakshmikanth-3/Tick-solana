import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicKey } from "@solana/web3.js";
import { PublicShell } from "@/components/PublicShell";
import { housePubkey, marketProof, SETTLE_TOLERANCE, type MarketProof } from "@/lib/server/chain";
import { SOLANA, vaultPda } from "@/lib/solana/program";
import { explorer, price, short, signed, tokens, when } from "@/lib/format";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const isAddress = (s: string) => {
  try { return new PublicKey(s).toBase58() === s; } catch { return false; }
};

export async function generateMetadata({ params }: { params: Promise<{ market: string }> }) {
  const { market } = await params;
  return { title: `Market ${short(market)} | Proof | Tick`, description: "Every number for this market, with the on-chain accounts that prove it." };
}

const OUTCOME = { open: "Live", settling: "Settling", won: "Won", lost: "Lost", void: "Refunded" } as const;
const KIND = { stake: "Stake", settle: "Settle", claim: "Claim", other: "Other" } as const;

/**
 * Everything about one market, with the account or transaction that proves each number.
 *
 * Built for the person who does not take the app's word for it: the market address can be derived
 * from its terms, the settlement price can be checked against the close, and the payout is shown as
 * the arithmetic the program runs. Nothing on this page comes from our own storage.
 */
export default async function MarketPage({ params }: { params: Promise<{ market: string }> }) {
  const { market } = await params;
  if (!isAddress(market)) notFound();

  let proof: MarketProof | null = null;
  let error: string | null = null;
  try {
    proof = await marketProof(market);
  } catch (e) {
    error = (e as Error).message;
  }
  if (!error && !proof) notFound();

  if (error || !proof) {
    return (
      <PublicShell>
        <div className="page-empty">The chain could not be read just now ({error}). Reload in a moment.</div>
      </PublicShell>
    );
  }

  const m = proof.market;
  const nowS = Math.floor(Date.now() / 1000);
  const status = m.settled ? (m.void ? "Voided · refunded" : `Settled · ${m.aboveWon ? "ABOVE" : "BELOW"} won`) : nowS < m.closesAt ? "Open" : "Closed · awaiting settlement";
  const sp = proof.settlementPrice;
  const house = housePubkey();

  return (
    <PublicShell>
      <section className="page-intro">
        <h1>{m.symbol} · <span className="mono">${price(m.strikeNumber)}</span></h1>
        <p>
          <b className="pill">{status}</b>{" "}
          Will {m.symbol} be above <strong>${price(m.strikeNumber)}</strong> at <strong>{when(m.closesAt)}</strong>?
          {m.settlePriceNumber !== null && (
            <> It settled at <strong>${price(m.settlePriceNumber)}</strong>, so <strong>{m.aboveWon ? "ABOVE" : "BELOW"}</strong> won.</>
          )}
        </p>
      </section>

      <section className="proof-block" aria-label="Verify it yourself">
        <h2>Verify it yourself</h2>
        <dl className="proof-list">
          <div><dt>Program</dt><dd><a className="mono" href={explorer("address", SOLANA.programId.toBase58())} target="_blank" rel="noreferrer">{SOLANA.programId.toBase58()}</a></dd></div>
          <div>
            <dt>Market account</dt>
            <dd>
              <a className="mono" href={explorer("address", m.address)} target="_blank" rel="noreferrer">{m.address}</a>
              <small>A PDA, so it is derived rather than stored: seeds <code>[&quot;market&quot;, feed_id, strike, closes_at]</code> = <code>[&quot;market&quot;, {short(m.feedId, 6)}, {m.strike.toString()}, {m.closesAt}]</code>. Derive it and you get this address; nobody chose it.</small>
            </dd>
          </div>
          <div><dt>Vault</dt><dd><a className="mono" href={explorer("address", vaultPda(new PublicKey(m.address)).toBase58())} target="_blank" rel="noreferrer">{vaultPda(new PublicKey(m.address)).toBase58()}</a><small>The token account holding both pools, owned by the market PDA. Only the program can move it.</small></dd></div>
          <div><dt>Stake token</dt><dd><a className="mono" href={explorer("address", m.mint)} target="_blank" rel="noreferrer">{m.mint}</a><small>tUSD, a devnet test token. Six decimals.</small></dd></div>
          <div><dt>Pyth feed</dt><dd><code className="mono">0x{m.feedId}</code></dd></div>
          {m.settled && !m.void && (
            <div>
              <dt>Settlement price</dt>
              <dd>
                <span className="mono">${price(m.settlePriceNumber ?? 0)}</span> recorded on the market account.
                {sp && (
                  <small>
                    Read from{" "}
                    <a className="mono" href={explorer("address", sp.account)} target="_blank" rel="noreferrer">{short(sp.account, 6)}</a>
                    {sp.sponsored
                      ? ", the live sponsored feed account. Its contents have moved on since, so check the price above against Pyth's history for the close."
                      : <>, a Pyth update posted for this settlement and verified by the Pyth receiver. Published at {when(sp.publishTime)}: <strong>{sp.offBySeconds >= 0 ? "+" : ""}{sp.offBySeconds}s</strong> from the close, inside the program&apos;s ±{SETTLE_TOLERANCE}s rule {Math.abs(sp.offBySeconds) <= SETTLE_TOLERANCE ? "✓" : "✗"}.</>}
                  </small>
                )}
              </dd>
            </div>
          )}
          <div>
            <dt>The rule</dt>
            <dd>
              ABOVE wins if and only if the settlement price is strictly greater than the strike.
              {m.settlePriceNumber !== null && (
                <small className="mono">{price(m.settlePriceNumber)} {m.settlePriceNumber > m.strikeNumber ? ">" : "≤"} {price(m.strikeNumber)} → {m.aboveWon ? "ABOVE" : "BELOW"}</small>
              )}
            </dd>
          </div>
        </dl>
      </section>

      <section className="proof-block" aria-label="Pools and payout">
        <h2>Pools and payout</h2>
        <section className="stat-row">
          <div className="stat"><span>ABOVE pool</span><strong>{tokens(Number(m.poolAbove) / 1e6)}</strong></div>
          <div className="stat"><span>BELOW pool</span><strong>{tokens(Number(m.poolBelow) / 1e6)}</strong></div>
          <div className="stat"><span>Fee (2% of losing pool)</span><strong>{tokens(Number(m.fee) / 1e6)}</strong></div>
        </section>
        {m.void ? (
          <p className="page-note-plain">One side was empty, or nobody settled within ten minutes of the close, so the program voided the market. Every stake comes back in full; no fee is taken.</p>
        ) : proof.math ? (
          <div className="proof-math">
            <p className="mono">each winner = stake + (losing pool − fee) × stake / winning pool</p>
            <p className="mono">= stake + ({tokens(proof.math.losingPool)} − {tokens(proof.math.fee)}) × stake / {tokens(proof.math.winningPool)}</p>
            <ul>
              <li>Paid to winners in total: <strong>{tokens(proof.math.distributed)}</strong></li>
              <li>Settler&apos;s bounty, half the fee capped at 2: <strong>{tokens(proof.math.bounty)}</strong>. This is why anyone bothers to settle.</li>
              <li>
                Left in the vault: <strong>{tokens(proof.math.stranded)}</strong>. The other half of the fee has no instruction that can move it.
                That is a known limitation of the deployed program, listed in the README, not a hidden house cut.
              </li>
            </ul>
          </div>
        ) : (
          <p className="page-note-plain">{nowS < m.closesAt ? "The window is still open." : "Closed and waiting to be settled. Settlement is permissionless: anyone can call it and earn the bounty."}</p>
        )}
      </section>

      <section className="proof-block" aria-label="Positions">
        <h2>Positions</h2>
        {proof.positions.length === 0 ? (
          <div className="page-empty">No positions.</div>
        ) : (
          <div className="chain-table" role="table" style={{ ["--cols" as string]: "1.4fr 0.7fr 0.8fr 0.9fr 0.9fr 0.8fr" }}>
            <div className="chain-head" role="row"><span>Trader</span><span>Side</span><span>Stake</span><span>Result</span><span>Payout</span><span>Claimed</span></div>
            {proof.positions.map((p) => (
              <div className={`chain-row tone-${p.outcome}`} role="row" key={`${p.position}-${p.side}`}>
                <span><Link className="mono" href={`/w/${p.owner}`}>{short(p.owner)}</Link>{p.owner === house && <em className="chain-badge" title="The server's wallet, which takes the other side of a lone stake so a solo trader still gets a real result.">demo liquidity</em>}</span>
                <span className={p.side === "ABOVE" ? "side-up" : "side-down"}>{p.side}</span>
                <span className="mono">{tokens(p.stake)}</span>
                <span><b className="pill">{OUTCOME[p.outcome]}</b>{p.pnl !== null && p.outcome !== "void" && <> <span className="mono">{signed(p.pnl)}</span></>}</span>
                <span className="mono">{p.payout === null ? "–" : tokens(p.payout)}</span>
                <span>{p.claimed ? "Yes" : "No"}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="proof-block" aria-label="Activity">
        <h2>Every transaction</h2>
        {proof.activity.length === 0 ? (
          <div className="page-empty">No transactions found.</div>
        ) : (
          <ol className="proof-activity">
            {proof.activity.map((a) => (
              <li key={a.signature} className={a.ok ? "" : "is-failed"}>
                <b className="pill">{KIND[a.kind]}</b>
                <span>{a.at ? when(a.at) : "–"}</span>
                {a.by && <Link className="mono" href={`/w/${a.by}`}>{short(a.by)}</Link>}
                <a className="mono" href={explorer("tx", a.signature)} target="_blank" rel="noreferrer">{short(a.signature, 8)} ↗</a>
                {!a.ok && <em>failed</em>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </PublicShell>
  );
}
