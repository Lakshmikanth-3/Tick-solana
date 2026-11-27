"use client";

import { useState, useSyncExternalStore } from "react";
import { Copy, Check, XLogo } from "@phosphor-icons/react";

/**
 * Posting a result. The number is the reason for the post, so the text leads with it and the
 * link carries the card that proves it.
 */
export function ShareActions({ address, net, compact = false }: { address: string; net: number; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  // The server has no origin to render, so the link is relative in the server's HTML and
  // absolute once mounted. Read through useSyncExternalStore rather than branching on
  // `window` during render, which would hydrate to different HTML.
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => ""
  );
  const url = `${origin}/w/${address}`;
  // Devnet tokens, so no dollar sign: the card says what the chain says, in the unit it uses.
  const text = net >= 0
    ? `+${net.toFixed(2)} tUSD calling thirty-second markets on Tick, settled on Solana. Every number is on chain.`
    : `${net.toFixed(2)} tUSD calling thirty-second markets on Tick. Running it back.`;

  return (
    <div className={`share-actions ${compact ? "is-compact" : ""}`}>
      <a className="share-x" href={`https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`} target="_blank" rel="noreferrer">
        <XLogo weight="bold" /> Post it
      </a>
      <button
        type="button"
        className="share-copy"
        onClick={() => {
          // Refused when the page is not focused or the browser blocks it; the link is still on screen.
          navigator.clipboard?.writeText(url).catch(() => {});
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        }}
      >
        {copied ? <Check weight="bold" /> : <Copy weight="bold" />} {copied ? "Link copied" : "Copy link"}
      </button>
    </div>
  );
}
