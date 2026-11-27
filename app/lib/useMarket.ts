"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Connection } from "@solana/web3.js";
import {
  SOLANA, hexBytes, marketPda, readMarket, readPrice,
} from "@/lib/solana/program";
import { ACCEPT_MARGIN_S, WINDOW_S, priceToNumber, type Terms } from "@/lib/market";
import type { FeedSpec } from "@/lib/pyth";

const connection = new Connection(SOLANA.rpc, "confirmed");

/**
 * Everything the trading UI needs, read from Solana. No fabricated values.
 *
 * WHY THE PRICE CAN LOOK STALE: Pyth is a pull oracle. The sponsored feed account only moves when
 * somebody pays to post a signed update, so a stale reading here is the honest state of the chain
 * rather than a bug in this hook, and a shut cutoff is the mechanism working. SOL and ETH are kept
 * warm on devnet; BTC is not, which is why `needsOwnPrice` posts one before a stake.
 */
export interface MarketView {
  /** Live on-chain Pyth price, in feed units, and as a number. */
  price: bigint | null;
  priceNumber: number | null;
  /** Seconds since the on-chain price was published. */
  priceAge: number | null;
  /** Whether a stake would be accepted right now, by the program's own margin. */
  cutoffOpen: boolean;
  acceptMargin: number;
  /** The market currently open for staking on this feed. */
  terms: Terms | null;
  /** The window's opening strike, before any override: where the strike ladder centres. */
  openStrike: bigint | null;
  /** The market's PDA, base58. Null until the terms are known. */
  id: string | null;
  /** Seconds until this window closes. */
  secondsToClose: number;
  /** Real pool totals, in token base units (6 decimals). */
  poolAbove: bigint;
  poolBelow: bigint;
  /** Pool-implied probability of ABOVE, in basis points. 5000 when the pool is empty. */
  impliedAboveBps: number;
  /** True once both sides have money — below this a market VOIDS and refunds. */
  twoSided: boolean;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

/**
 * @param windowS Window length in seconds. Every listed duration is a multiple of the program's
 *   30s grid, so a longer market is only a further-out close — the program needs no change.
 */
export function useMarket(
  feed: FeedSpec,
  windowS: number = WINDOW_S,
  /** A price the trader chose instead of the opening one. Any strike is valid on chain. */
  strikeOverride: bigint | null = null,
  pollMs = 2500,
): MarketView {
  const [price, setPrice] = useState<bigint | null>(null);
  const [publishTime, setPublishTime] = useState<number | null>(null);
  const [pools, setPools] = useState<{ above: bigint; below: bigint }>({ above: 0n, below: 0n });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  // Local clock, so the countdown is smooth between polls rather than jumping.
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  // The same tick rolls the window over: the moment this one closes, refetch, so the UI never
  // offers a stake the program would refuse. Guarded so one close triggers one refetch.
  const closesAtRef = useRef<number | null>(null);
  const rolledRef = useRef<number | null>(null);
  useEffect(() => {
    const t = setInterval(() => {
      const s = Math.floor(Date.now() / 1000);
      setNow(s);
      const closes = closesAtRef.current;
      if (closes !== null && s >= closes && rolledRef.current !== closes) {
        rolledRef.current = closes;
        setTick((n) => n + 1);
      }
    }, 1000);
    return () => clearInterval(t);
  }, []);

  // The strike is Pyth's price at the instant this window OPENED, snapped to the grid, looked up
  // by /api/strike. Every client gets the same number, so everyone stakes into the same market. It
  // cannot come from this browser's own price reads: those differ by a poll or two between
  // clients, which splits pools at grid boundaries.
  const windowClose = Math.floor(now / windowS) * windowS + windowS;
  const [strikeFor, setStrikeFor] = useState<{ key: string; strike: bigint } | null>(null);
  const strikeKey = `${feed.id}:${windowClose}:${windowS}`;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const res = await fetch(
          `/api/strike?feedId=${feed.id}&closesAt=${windowClose}&window=${windowS}`,
          { cache: "no-store" },
        );
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { strike: string };
        if (!cancelled) setStrikeFor({ key: strikeKey, strike: BigInt(body.strike) });
      } catch {
        // Window just opened and Hermes may not have the instant yet; retry shortly.
        if (!cancelled) timer = setTimeout(load, 700);
      }
    }
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [feed.id, windowClose, windowS, strikeKey]);

  // Never show a strike belonging to another window or feed: no terms until it matches.
  const openStrike = strikeFor && strikeFor.key === strikeKey ? strikeFor.strike : null;
  const terms = useMemo<Terms | null>(() => {
    const strike = strikeOverride ?? openStrike;
    return strike === null
      ? null
      : { feedId: feed.id, strike, expo: feed.expo, closesAt: BigInt(windowClose) };
  }, [strikeOverride, openStrike, feed, windowClose]);

  // The market's address is derived, not stored: the terms name it.
  const id = useMemo(
    () =>
      terms
        ? marketPda({
            feedId: hexBytes(terms.feedId),
            strike: terms.strike,
            expo: terms.expo,
            closesAt: terms.closesAt,
          }).toBase58()
        : null,
    [terms],
  );

  const refetch = useCallback(() => setTick((n) => n + 1), []);

  // A different feed must not inherit the previous feed's price, or the new market is struck from
  // the wrong asset for a moment. Cleared during render, so that wrong price is never committed.
  const [pricedFeed, setPricedFeed] = useState(feed);
  if (pricedFeed !== feed) {
    setPricedFeed(feed);
    setPrice(null);
    setPublishTime(null);
  }

  // The price account the program itself reads.
  useEffect(() => {
    let cancelled = false;

    async function read() {
      try {
        const p = await readPrice(connection, hexBytes(feed.id));
        if (cancelled) return;
        if (!p) {
          setError(`${feed.symbol}: no Pyth price account on devnet`);
          setLoading(false);
          return;
        }
        // A changed exponent would silently redenominate the strike; surface it rather than
        // quietly pricing the market wrong.
        setError(p.expo !== feed.expo ? `${feed.symbol}: feed exponent is ${p.expo}, expected ${feed.expo}` : null);
        setPrice(p.price);
        setPublishTime(p.publishTime);
        setLoading(false);
      } catch (e) {
        if (cancelled) return;
        setError((e as Error).message);
        setLoading(false);
      }
    }

    void read();
    const t = setInterval(read, pollMs);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [feed, pollMs, tick]);

  // Pool reads, keyed to the current market. A market with no stakes has no account yet, which
  // reads as null and is simply an empty pool rather than an error.
  useEffect(() => {
    if (!terms) return;
    let cancelled = false;
    const solanaTerms = {
      feedId: hexBytes(terms.feedId),
      strike: terms.strike,
      expo: terms.expo,
      closesAt: terms.closesAt,
    };

    async function readPools() {
      try {
        const m = await readMarket(connection, solanaTerms);
        if (cancelled) return;
        setPools(m ? { above: m.poolAbove, below: m.poolBelow } : { above: 0n, below: 0n });
      } catch {
        /* a market with no stakes yet has no account; not worth surfacing */
      }
    }

    void readPools();
    const t = setInterval(readPools, pollMs);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [id, terms, pollMs]);

  const secondsToClose = terms ? Math.max(0, Number(terms.closesAt) - now) : 0;

  // Feeds the clock above the close it is counting down to.
  useEffect(() => {
    closesAtRef.current = terms ? Number(terms.closesAt) : null;
  });

  // Pool-implied odds. An empty or one-sided book is an even-money prior rather than a certainty:
  // with nothing on one side there is no information in the pool yet.
  const total = pools.above + pools.below;
  const impliedAboveBps = total === 0n ? 5000 : Number((pools.above * 10_000n) / total);

  const priceAge = publishTime === null ? null : Math.max(0, now - publishTime);

  return {
    price,
    priceNumber: price === null ? null : priceToNumber(price, feed.expo),
    priceAge,
    cutoffOpen: priceAge !== null && priceAge <= ACCEPT_MARGIN_S,
    acceptMargin: ACCEPT_MARGIN_S,
    terms,
    openStrike,
    id,
    secondsToClose,
    poolAbove: pools.above,
    poolBelow: pools.below,
    impliedAboveBps,
    twoSided: pools.above > 0n && pools.below > 0n,
    loading,
    error,
    refetch,
  };
}
