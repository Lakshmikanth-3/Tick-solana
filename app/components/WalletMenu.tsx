"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, SignOut, UserCircle, Wallet } from "@phosphor-icons/react";
import { Avatar } from "@/components/Avatar";
import { openAuth } from "@/lib/authSession";
import type { useTickWallet } from "@/lib/useTickWallet";

type Wallet_ = ReturnType<typeof useTickWallet>;

/**
 * The header wallet control. Signed out it offers Log in and Sign up; signed in it opens a
 * small menu with the profile, the address and Log out.
 *
 * The button always opens the menu. It used to switch networks instead whenever the wallet
 * reported another chain, which left no way to reach the profile from a page whose header is
 * this button: the switch is an item inside the menu now.
 */
export function WalletMenu({ wallet, onCopied }: { wallet: Wallet_; onCopied?: (address: string) => void }) {
  const { status, account, connect, disconnect, isGuest } = wallet;
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const connected = status === "ready" && account;

  // Restoring a session, or signed in with the wallet still being created: neither is "signed out",
  // so show neither Log in nor Sign up. A held-open placeholder also stops the header jumping.
  if (!connected && (status === "loading" || status === "no-wallet")) {
    return (
      <button className="terminal-wallet" type="button" disabled aria-busy="true">
        <Wallet weight="bold" />{status === "no-wallet" ? "Setting up wallet…" : "…"}
      </button>
    );
  }

  if (!connected) {
    // With Privy configured, signing in has two front doors. Without it the only way in is
    // a browser wallet, so the single Connect button stays.
    if (!process.env.NEXT_PUBLIC_PRIVY_APP_ID) {
      return (
        <button className="terminal-wallet" type="button" onClick={() => void connect()}>
          <Wallet weight="bold" />Connect
        </button>
      );
    }
    return (
      <div className="auth-buttons">
        <button className="auth-login" type="button" onClick={() => openAuth("login")}>Log in</button>
        <button className="terminal-wallet" type="button" onClick={() => openAuth("signup")}>Sign up</button>
      </div>
    );
  }

  // Solana addresses are base58 and long, so the menu shows the ends and the full value inside.
  const shown = `${account.slice(0, 4)}…${account.slice(-4)}`;

  return (
    <div className="wallet-menu" ref={root}>
      <button
        className="terminal-wallet"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Avatar seed={account} size={22} />
        {shown}
        {isGuest && <em className="wallet-guest">guest</em>}
      </button>
      {open && (
        <div className="wallet-pop" role="menu">
          {isGuest && (
            <p className="wallet-guest-note">
              Guest wallet: its key lives only in this browser. Clearing site data loses it. Sign up to keep a
              wallet across devices.
            </p>
          )}
          <code>{account}</code>
          <a
            href={`https://explorer.solana.com/address/${account}?cluster=devnet`}
            target="_blank"
            rel="noreferrer"
            role="menuitem"
            className="wallet-pop-link"
            onClick={() => setOpen(false)}
          >
            <UserCircle weight="bold" />
            View on Solana Explorer
          </a>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              navigator.clipboard?.writeText(account).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
              onCopied?.(account);
            }}
          >
            {copied ? <Check weight="bold" /> : <Copy weight="bold" />}
            {copied ? "Copied" : "Copy address"}
          </button>
          <button
            type="button"
            role="menuitem"
            className="is-danger"
            onClick={() => {
              setOpen(false);
              void disconnect();
            }}
          >
            <SignOut weight="bold" />{isGuest ? "End guest session" : "Log out"}
          </button>
        </div>
      )}
    </div>
  );
}
