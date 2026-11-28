"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Info, Moon, Sun, Warning, X } from "@phosphor-icons/react";
import { Brand } from "@/components/Brand";
import { ASSET_ICONS as ICONS } from "@/components/CardBanner";
import { AmountPicker } from "@/components/AmountPicker";
import { useQueryString } from "@/lib/useQueryString";
import { StrikeStepper } from "@/components/StrikeStepper";
import { TVChart } from "@/components/TVChart";
import { StakeSheet } from "@/components/StakeSheet";
import { useSettings } from "@/lib/useSettings";
import { WalletMenu } from "@/components/WalletMenu";
import { ModeSwitch } from "@/components/ModeSwitch";
import { useSolanaStake, useSolanaWallet } from "@/lib/solana/useSolanaStake";
import { useAutoClaim } from "@/lib/solana/useAutoClaim";
import { useSolanaPositions, termsOf } from "@/lib/solana/useSolanaPositions";
import { SOLANA, hexBytes } from "@/lib/solana/program";
import { RailGrip } from "@/components/RailGrip";
import { TickerStrip } from "@/components/TickerStrip";
import { PositionsDock } from "@/components/PositionsDock";
import { useTickWallet } from "@/lib/useTickWallet";
import { startGuest } from "@/lib/guest";
import { useMarket } from "@/lib/useMarket";
import { useLiveQuote } from "@/lib/useLivePrice";
import { nextOpenLabel } from "@/lib/marketHours";
import { useTheme } from "@/lib/useTheme";
import { FEEDS } from "@/lib/pyth";
import { DURATIONS, WINDOW_S, fmtUsd, toUsd } from "@/lib/market";

/** Seconds left at which the countdown turns red — long enough to still act on. */
const URGENT_AT = 8;
/** No new stake in the last seconds of a window: see `tooLate`. */
const LOCK_S = 15;

export function MarketTerminal() {
  const { settings, update: updateSettings } = useSettings();

  // The board links here carrying the market it was showing, so a card and the terminal
  // are the same market rather than two that merely look alike. The query string is read
  // as external state (see useQueryString) instead of being copied into state on mount,
  // which cost every visitor a second render.
  const search = useQueryString();
  const fromUrl = useMemo(() => {
    const q = new URLSearchParams(search);
    const w = Number(q.get("window"));
    const k = q.get("strike");
    return {
      feed: FEEDS.find((f) => f.symbol === q.get("feed")) ?? null,
      windowS: DURATIONS.some((d) => d.seconds === w) ? w : null,
      strike: k && /^\d+$/.test(k) ? BigInt(k) : null,
    };
  }, [search]);

  // Each of these is "what the trader picked here", which falls back to the link, which
  // falls back to the default. Picking on this page therefore always wins, and nothing
  // has to be copied anywhere when the link changes.
  const [windowPick, setWindowPick] = useState<number | null>(null);
  const [strikePick, setStrikePick] = useState<bigint | null>(null);
  const [strikeCleared, setStrikeCleared] = useState(false);

  // On Solana the default is SOL/USD, whose sponsored price account devnet actually keeps
  // updating. BTC still works there, but it costs a price posting first, so it is a market someone
  // chooses rather than the one they land on.
  // SOL and ETH are the feeds kept warm on devnet, so the terminal lands on one that can be staked.
  const defaultFeed = FEEDS.find((f) => f.symbol === "SOL/USD") ?? FEEDS[0];
  const feed = fromUrl.feed ?? defaultFeed;
  const windowS =
    windowPick ??
    fromUrl.windowS ??
    (DURATIONS.some((d) => d.seconds === settings.defaultWindow) ? settings.defaultWindow : WINDOW_S);
  // A price the trader picked instead of the window's opening one, in feed units.
  const strikeOverride = strikePick ?? (strikeCleared ? null : fromUrl.strike);

  const setWindowS = useCallback((next: number) => setWindowPick(next), []);
  const setStrikeOverride = useCallback((next: bigint | null) => {
    setStrikePick(next);
    if (next === null) setStrikeCleared(true);
  }, []);
  const [amount, setAmount] = useState(1);
  // No selected side any more: a side IS the action. `pending` holds the side awaiting
  // confirmation; whether there is one at all is a setting (one tap, confirm or slide).
  const [pending, setPending] = useState<"ABOVE" | "BELOW" | null>(null);
  const solana = useSolanaStake();
  const solanaWallet = useSolanaWallet();
  const solanaPositions = useSolanaPositions(solanaWallet.address);
  // The amount default still copies into state, because the field is edited in place.
  const amountTouched = useRef(false);
  useEffect(() => {
    if (!amountTouched.current) setAmount(settings.defaultAmount);
  }, [settings.defaultAmount]);
  // A notice is either a confirmation or a refusal, and the two must not look alike: a failed stake
  // used to draw the same green tick as a successful one.
  const [noticeState, setNoticeState] = useState<{ text: string; bad: boolean } | null>(null);
  const notice = noticeState?.text ?? null;
  const setNotice = useCallback((text: string | null, bad = false) => {
    setNoticeState(text === null ? null : { text, bad });
  }, []);
  /** The window the trader saw when they tapped, held so confirming cannot quietly move it. */
  const frozenRef = useRef<{ strike: bigint; closesAt: bigint } | null>(null);
  const wallet = useTickWallet();
  const { status, account, connect } = wallet;
  const { theme, toggle: toggleTheme } = useTheme();

  const market = useMarket(feed, windowS, strikeOverride);
  // Follows each stake through settlement to a payout. Without it a window closes and
  // says nothing, which is indistinguishable from the money simply being gone.
  const positions = solanaPositions;

  // The newest window that has settled since this page loaded, raised to a card once and then
  // dismissed. A 30-second market that closes in silence reads as one that kept the money.
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [claiming, setClaiming] = useState<string | null>(null);
  const [pageOpenedAt] = useState(() => Math.floor(Date.now() / 1000));
  // The newest settled window not yet dismissed. Only recent ones, so dismissing a card does not
  // bring up the whole history one at a time.
  const justResolved = useMemo(() => positions.rows
    .filter((p) => p.outcome !== 0 && p.closesAt > pageOpenedAt - 600 && !dismissed.has(p.market))
    .sort((a, b) => b.closesAt - a.closesAt)[0] ?? null, [positions.rows, dismissed, pageOpenedAt]);
  useAutoClaim(positions.rows, positions.markClaimed);

  const claimPosition = useCallback(async (market: string) => {
    const row = positions.rows.find((p) => p.market === market);
    if (!row) return { ok: false, message: "That position is no longer in this browser's record." };
    setClaiming(market);
    const res = await solana.claim(termsOf(row));
    if (res.ok) positions.markClaimed(market, res.signature);
    await positions.refresh();
    setClaiming(null);
    return res;
  }, [positions, solana]);

  // Observed price history: real readings accumulated since this page loaded, not a
  // generated series. Starts empty by design — the proper fix for a longer window is an
  // indexer over Staked/Settled events rather than anything invented here.
  // Chart and headline read Pyth directly (free, several updates a second); the cutoff
  // and settlement still use the on-chain price, which is what the contract checks.
  const quote = useLiveQuote(feed);
  const livePrice = quote?.price ?? null;
  // An equity whose price has stopped publishing is a closed exchange: every stake would be
  // refused by the freshness cutoff, so the ticket says so instead of inviting one.
  const closed = feed.kind === "equity" && quote?.frozen === true;
  const shownPrice = livePrice ?? market.priceNumber;
  const history = usePriceHistory(shownPrice, feed.symbol);

  const impliedAbove = market.impliedAboveBps / 100;
  const strikeNumber = market.terms ? Number(market.terms.strike) * 10 ** feed.expo : null;


  // Pool-ratio payout if this stake joined now and its side won. Parimutuel, so this
  // moves with every later stake — labelled as an estimate, never a quote.
  // What each side pays, so both buttons can carry their own number. Without a selected
  // side there is nothing to tie a single figure to.
  const returnFor = useCallback(
    (which: "ABOVE" | "BELOW") => {
      const mine = BigInt(Math.round(amount * 1e6));
      if (mine === 0n) return 0;
      const win = which === "ABOVE" ? market.poolAbove : market.poolBelow;
      const lose = which === "ABOVE" ? market.poolBelow : market.poolAbove;
      if (lose === 0n) return amount; // no counterparty yet: a void refunds the stake
      const profit = (lose * mine) / (win + mine);
      const fee = (profit * 200n) / 10_000n;
      return toUsd(mine + profit - fee);
    },
    [amount, market.poolAbove, market.poolBelow]
  );

  /** A click on a side is the order. The modal, when shown, only confirms it. */
  function requestStake(which: "ABOVE" | "BELOW") {
    setNotice(null);
    if (status !== "ready") { void connect(); return; }
    if (closed) { setNotice(`${feed.symbol} trades on US market hours. It reopens ${nextOpenLabel()}.`, true); return; }
    if (amount <= 0) { setNotice("Enter an amount above zero first.", true); return; }
    if (tooLate) return;
    if (!market.terms) { setNotice("No open window right now.", true); return; }
    // What the trader is looking at, frozen now. The window rolls every thirty seconds and a
    // confirm sheet can stay open across one, so reading the live market again at confirm time
    // would stake them into a different strike and a different close than the ones they agreed to.
    const frozen = { strike: strikeOverride ?? market.terms.strike, closesAt: market.terms.closesAt };
    // A guest stakes in one tap: the tokens have no value, and a confirm step can outlast a
    // thirty-second window. A guest who picked slide-to-confirm keeps it.
    if (settings.stakeMode === "tap" || (wallet.isGuest && settings.stakeMode === "confirm")) { void placeStake(which, frozen); return; }
    frozenRef.current = frozen;
    setPending(which);
  }

  async function placeStake(which: "ABOVE" | "BELOW", frozen: { strike: bigint; closesAt: bigint }) {
    setPending(null);
    setNotice(null);

    // The window runs through the Anchor program: the strike and the close second come from
    // /api/strike exactly as the board shows them, so what is signed is what was on screen.
    if (!solanaWallet.address) {
      setNotice("Setting up your Solana wallet. Try again in a moment; if it keeps saying this, Solana wallets are switched off for this app.", true);
      void solanaWallet.create().catch(() => {});
      return;
    }
    // The window the trader agreed to may have closed while they were confirming. Staking the NEW
    // window would move their bet to a different strike without asking, so stop and let them look.
    if (Number(frozen.closesAt) <= Math.floor(Date.now() / 1000)) {
      setNotice(
        "That window closed while you were confirming, and the next one has its own strike. " +
          "Nothing was staked. Tap a side again to take the new window.",
        true,
      );
      return;
    }
    const terms = {
      feedId: hexBytes(feed.id),
      strike: frozen.strike,
      expo: feed.expo,
      closesAt: frozen.closesAt,
    };
    const units = BigInt(Math.round(amount * 1e6));
    const r = await solana.submit(terms, which === "ABOVE", units);
    if (!r.ok) { setNotice(r.message, true); return; }

    // The terms are kept the moment the stake lands: the program stores a market under their
    // hash, so losing them here would make the position impossible to follow afterwards.
    solanaPositions.record(terms, which, amount, feed.symbol, r.signature);
    // How long Solana took, on screen: the speed is the product, so it is shown rather than claimed.
    const took = r.confirmMs !== undefined ? ` Confirmed on Solana in ${(r.confirmMs / 1000).toFixed(1)}s.` : "";
    setNotice(`Staked ${amount} tUSD ${which}.${took} Settles when the window closes.`);

    // Nobody on the other side means a refund, never a result. Ask for demo liquidity, so a trader on
    // their own still sees the market resolve; the server's wallet takes the empty side, openly.
    void solana.requestCounter(terms).then((c) => {
      if (!c.ok) {
        setNotice(`Staked ${amount} tUSD ${which}.${took} The other side was not taken${c.message ? `: ${c.message}` : "."} If nobody takes it, the stake is refunded to your wallet.`, true);
        return;
      }
      if (c.took) {
        setNotice(
          `Staked ${amount} tUSD ${which}.${took} The demo liquidity wallet took ${c.took} with ${c.amount?.toFixed(2)} tUSD, so this market will pay out.`,
        );
      }
    });

    // The positions hook asks the settler once the window has closed, and retries until it settles.
  }



  const secondsToClose = market.secondsToClose;
  // A stake takes several seconds to post a price, confirm and be matched. One tapped this close to
  // the end would miss the window or be refunded unmatched, so the buttons wait for the next one.
  const tooLate = market.terms !== null && secondsToClose < LOCK_S;
  const ageLabel = market.priceAge === null ? "-" : `${market.priceAge}s old`;

  return (
    <div className="terminal-shell is-flat">
      <TickerStrip />
      <header className="terminal-header">
        <Link href="/" className="terminal-back" aria-label="Back to landing page"><ArrowLeft /></Link><Brand />
        {/* The countdown is the product. A 30-second window that you have to hunt for in
            a corner is a window you will miss, so it gets the centre of the header and
            turns red once there is barely time left to act. */}
        <div className={`window-clock ${secondsToClose <= URGENT_AT ? "is-urgent" : ""}`} role="timer" aria-live="off">
          <span className="window-clock-label">Window closes in</span>
          <strong className="window-clock-value">{String(secondsToClose).padStart(2, "0")}<small>s</small></strong>
        </div>
        <nav className="terminal-nav" aria-label="Account">
          <Link href="/markets">Markets</Link>
          <Link href="/portfolio">Portfolio</Link>
          <Link href="/leaderboard">Leaderboard</Link>
        </nav>
        <ModeSwitch />
        <button
          className="theme-toggle"
          type="button"
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          title={theme === "dark" ? "Light theme" : "Dark theme"}
        >{theme === "dark" ? <Sun weight="bold" /> : <Moon weight="bold" />}</button>
        <WalletMenu
          wallet={wallet}
          onCopied={(addr) => setNotice(`Wallet address copied: ${addr}`)}
        />
      </header>
      {/* Draining bar under the header: the same countdown, readable without reading. */}
      <div className={`window-bar ${secondsToClose <= URGENT_AT ? "is-urgent" : ""}`} aria-hidden="true">
        <span style={{ width: `${(secondsToClose / windowS) * 100}%` }} />
      </div>
      <main className="terminal-main">
        <section className="terminal-chart-panel" aria-label={`${feed.symbol} market chart`}>
          <div className="terminal-toolbar">
            {/* The market is chosen on the board, so this names it instead of offering a menu. */}
            <div className="asset-select is-static">
              <span className="asset-icon"><Image src={ICONS[feed.symbol]} alt="" width={24} height={24} /></span><span><strong>{feed.symbol}</strong><small>{feed.label}</small></span>
            </div>
            <div className="term-durations" role="tablist" aria-label="Window length">
              {DURATIONS.map((d) => (
                <button key={d.seconds} type="button" role="tab" aria-selected={windowS === d.seconds} className={windowS === d.seconds ? "is-active" : ""} onClick={() => setWindowS(d.seconds)}>{d.label}</button>
              ))}
            </div>
            <div className="terminal-price"><strong>${shownPrice === null ? "-" : formatPrice(shownPrice)}</strong><span className={history.change >= 0 ? "positive" : "negative"}>{history.change >= 0 ? "+" : ""}{history.change.toFixed(2)}%</span></div>
            {/* One dot instead of a card. The cutoff only matters as open or shut, and
                when it is shut the useful thing is a way to reopen it. */}
            <span
              className={`cutoff-chip ${market.cutoffOpen ? "is-open" : "is-idle"}`}
              title={market.cutoffOpen
                ? `The posted price is ${ageLabel}, inside the ${market.acceptMargin}s acceptance margin.`
                : `The posted price is ${ageLabel}. A fresh one is posted just before your stake.`}
            >
              <span className="cutoff-indicator" />
              {market.cutoffOpen ? "Open" : "Price posts with your stake"}
            </span>
          </div>
          {!market.cutoffOpen && market.priceAge !== null && (
            <p className="cutoff-note">
              The on-chain price for {feed.symbol} is {ageLabel}, past the {market.acceptMargin}s
              margin — so a fresh signed Pyth update is posted just before your
              stake. Nothing is settled against a stale price.
            </p>
          )}
          <div className="price-chart tv-host">
            <TVChart feed={feed} livePrice={livePrice} strike={strikeNumber} theme={theme} />
          </div>
        </section>
        <div className="terminal-rail">
        <RailGrip />
        <aside className="terminal-ticket" aria-label="Market order">
          <div className="ticket-heading"><h1>Will {feed.symbol} close above</h1></div>
          <StrikeStepper open={market.openStrike} value={strikeOverride} expo={feed.expo} onChange={setStrikeOverride} />
          <div className="pool-split"><div><span>Pool sentiment</span><strong>{impliedAbove.toFixed(0)}% above</strong></div><div className="pool-track"><span style={{ width: `${impliedAbove}%` }} /></div><div className="pool-labels"><span>${fmtUsd(market.poolAbove)} ABOVE</span><span>${fmtUsd(market.poolBelow)} BELOW</span></div></div>
          {market.poolAbove === 0n && market.poolBelow === 0n && <p className="ticket-disclosure">Nobody has called this window yet. Take a side and you set the opening price; if nobody takes the other side the market voids and your stake comes back in full.</p>}
          {!market.twoSided && (market.poolAbove > 0n || market.poolBelow > 0n) && <p className="ticket-disclosure">One side only so far. If nobody takes the other side this market voids and everyone is refunded.</p>}
          <fieldset className="side-picker is-order"><legend>{closed ? `Market closed · reopens ${nextOpenLabel()}` : status !== "ready" ? "Log in to take a side" : solana.busy ? solana.step || "Staking…" : tooLate ? `Closing: next window in ${secondsToClose}s` : `Tap a side to stake ${amount} tUSD`}</legend>
            <button type="button" className="side-up" disabled={solana.busy || closed || tooLate || !market.terms} onClick={() => requestStake("ABOVE")}>
              <span>Above</span><strong>{impliedAbove.toFixed(0)}%</strong><small>{market.poolBelow === 0n ? "first in" : `pays ${returnFor("ABOVE").toFixed(2)}`}</small>
            </button>
            <button type="button" className="side-down" disabled={solana.busy || closed || tooLate || !market.terms} onClick={() => requestStake("BELOW")}>
              <span>Below</span><strong>{(100 - impliedAbove).toFixed(0)}%</strong><small>{market.poolAbove === 0n ? "first in" : `pays ${returnFor("BELOW").toFixed(2)}`}</small>
            </button>
          </fieldset>
          <AmountPicker value={amount} onChange={(n) => { amountTouched.current = true; setAmount(n); }} />
          {status !== "ready" && (
            <>
              <button className="ticket-primary" type="button" onClick={() => void connect()}>
                Log in to take a side
              </button>
              {/* No account needed to see a market resolve: a devnet wallet in this browser. */}
              <button className="ticket-secondary" type="button" onClick={() => startGuest()}>
                Try as a guest · no sign-up
              </button>
            </>
          )}
          <p className="ticket-disclosure">Devnet tUSD, no monetary value.</p>
        </aside>
        </div>
      </main>
      <footer className="terminal-footer">
        <span><i /> Solana devnet</span>
        <a className="footer-toggle" href={SOLANA.explorer("address", SOLANA.programId.toBase58())} target="_blank" rel="noreferrer">
          <span className="footer-toggle-dot" />
          Program {SOLANA.programId.toBase58().slice(0, 4)}…{SOLANA.programId.toBase58().slice(-4)}
        </a>
      </footer>
      <PositionsDock
        positions={positions.rows}
        account={account}
        justResolved={justResolved}
        dismiss={() => justResolved && setDismissed((d) => new Set(d).add(justResolved.market))}
        claim={claimPosition}
        claiming={claiming}
      />
      {pending && settings.stakeMode !== "tap" && (
        <StakeSheet
          mode={settings.stakeMode}
          tone={pending === "ABOVE" ? "up" : "down"}
          eyebrow={`${feed.symbol} · closes in ${secondsToClose}s`}
          title={<>{amount} tUSD <em>{pending}</em> {strikeNumber === null ? "" : `$${formatPrice(strikeNumber)}`}</>}
          detail={payoutLine(returnFor(pending), amount)}
          confirmLabel={`Stake ${pending}`}
          onCancel={() => setPending(null)}
          onConfirm={() => { const f = frozenRef.current; if (f) void placeStake(pending, f); }}
          onAlwaysTap={() => { updateSettings({ stakeMode: "tap" }); const f = frozenRef.current; if (f) void placeStake(pending, f); }}
        />
      )}
      {market.error && <div className="terminal-notice" role="status"><Info weight="bold" /><p>{market.error}</p></div>}
      {noticeState && <div className={`terminal-notice ${noticeState.bad ? "is-bad" : ""}`} role={noticeState.bad ? "alert" : "status"}>{noticeState.bad ? <Warning weight="bold" /> : <Check weight="bold" />}<p>{noticeState.text}</p><button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}><X /></button></div>}
    </div>
  );
}

/**
 * What the confirm sheet says a stake returns. The total includes the stake, so it is also
 * broken into "your stake back plus the profit": the profit is the other side's money less
 * the 2% fee, which is the figure that matches what the portfolio later shows. With nobody
 * on the other side yet there is no profit to promise, and the market refunds instead.
 */
function payoutLine(total: number, stake: number): string {
  const profit = total - stake;
  if (profit <= 0.005) return "Nobody is on the other side yet. If it stays that way, you are refunded in full.";
  return `Pays about ${total.toFixed(2)} tUSD if it lands: your ${stake} back plus ${profit.toFixed(2)} profit after the 2% fee. Nothing if it does not.`;
}

/**
 * Keeps the prices this page has actually observed. Resets when the feed changes, since
 * mixing two assets' prices into one line would be meaningless.
 */
/**
 * Samples the on-chain price on a fixed cadence rather than only when it changes.
 *
 * Recording only on change meant a frozen oracle — the normal state when no keeper is
 * posting updates — produced a single point and therefore no line at all, which looked
 * like a broken chart. A flat line is the honest picture there: the price really is not
 * moving, because nobody is refreshing it.
 */
function usePriceHistory(price: number | null, symbol: string) {
  const [values, setValues] = useState<number[]>([]);
  const target = useRef<number | null>(price);
  useEffect(() => {
    target.current = price;
  });

  // Different asset, different series — mixing two assets into one line is meaningless.
  const [plotted, setPlotted] = useState(symbol);
  if (plotted !== symbol) {
    setPlotted(symbol);
    setValues([]);
  }

  /**
   * Plots the on-chain price exactly as read, sampled on a fixed cadence.
   *
   * An earlier version eased the plotted value toward the chain's. On load that eased
   * from whatever was last shown, so opening a token drew a long decay from a stale
   * level down to the real price — a curve that never existed on chain. The line now
   * contains only real readings; a flat stretch means the price really did not move.
   */
  useEffect(() => {
    const t = setInterval(() => {
      const v = target.current;
      if (v === null) return;
      setValues((prev) => [...prev, v].slice(-300));
    }, 250);
    return () => clearInterval(t);
  }, []);

  const change = values.length > 1 ? ((values[values.length - 1] - values[0]) / values[0]) * 100 : 0;
  return { values, change };
}

function formatPrice(value: number) {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: value > 1000 ? 0 : 2,
    maximumFractionDigits: value > 1000 ? 0 : 2,
  });
}


