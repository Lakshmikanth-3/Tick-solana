"use client";

import { useCallback } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { useSolanaWallet } from "@/lib/solana/useSolanaStake";
import { openAuth } from "@/lib/authSession";
import { endGuest } from "@/lib/guest";

/**
 * The one wallet the app has: a Privy embedded Solana wallet.
 *
 * This used to span two chains and hand back an EVM signer alongside an address. Tick runs
 * on Solana only now, so signing lives in `lib/solana/useSolanaStake` where the connection and the
 * program live with it, and this is reduced to what the chrome actually needs: who is signed in,
 * whether a wallet exists yet, and how to start a sign-in.
 */
/**
 * `loading` is Privy restoring a session it already has. It is not the same as signed out: treating
 * it that way showed every returning user "Log in / Sign up" for several seconds on each load, and
 * told a signed-in user on /portfolio to log in.
 */
export type WalletStatus = "loading" | "signed-out" | "no-wallet" | "ready";

export interface TickWallet {
  /** The Solana address, base58, or null when signed out or still creating. */
  account: string | null;
  status: WalletStatus;
  ready: boolean;
  authenticated: boolean;
  /** Trading from a keypair kept in this browser, with no account behind it (lib/guest). */
  isGuest: boolean;
  connect: () => void;
  disconnect: () => Promise<void>;
}

/** Privy's hooks throw outside its provider, and there is none when no app id is configured. */
const HAS_PRIVY = Boolean(process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim());

export function useTickWallet(): TickWallet {
  /* eslint-disable-next-line react-hooks/rules-of-hooks -- HAS_PRIVY is a build-time constant. */
  const privy = HAS_PRIVY ? usePrivy() : null;
  // With no Privy there is nothing to wait for, so it is ready from the first render.
  const ready = HAS_PRIVY ? (privy?.ready ?? false) : true;
  const authenticated = privy?.authenticated ?? false;
  const { address, isGuest } = useSolanaWallet();

  const connect = useCallback(() => openAuth("login"), []);
  const disconnect = useCallback(async () => {
    if (isGuest) { endGuest(); return; }
    await privy?.logout();
  }, [privy, isGuest]);

  // A guest is ready the moment its key exists: it has no session for Privy to restore.
  const status: WalletStatus = isGuest ? "ready" : !ready ? "loading" : !authenticated ? "signed-out" : address ? "ready" : "no-wallet";

  return { account: address, status, ready, authenticated, isGuest, connect, disconnect };
}
