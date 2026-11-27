"use client";

import { useEffect, useRef } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { useWallets, useCreateWallet } from "@privy-io/react-auth/solana";
import { useChain } from "@/lib/useChain";

/**
 * Makes sure a signed-in account has a Solana wallet.
 *
 * Privy creates an embedded wallet on login when the dashboard's `create_on_login` says so, and ours
 * now does, so this normally finds one already there and asks for nothing. It remains as a backstop
 * for an account that signed in before that setting was on, or whose creation failed: the client can
 * still ask for the wallet, with no UI of its own.
 */
export function SolanaWalletGuard() {
  const { ready, authenticated } = usePrivy();
  const { wallets } = useWallets();
  const { createWallet } = useCreateWallet();
  const { isSolana } = useChain();
  const asked = useRef(false);

  useEffect(() => {
    if (!ready || !authenticated || !isSolana) return;
    if (wallets.length > 0) { asked.current = false; return; }
    if (asked.current) return;
    asked.current = true;
    void createWallet().catch((e) => {
      // Not retried: a refusal here means the dashboard setting or the RPC configuration is wrong,
      // and asking again would only spin. It is logged so that failure is not invisible — wallet
      // creation hanging with nothing in the console is what made the last one so hard to find.
      console.error("[tick] could not create a Solana wallet:", e);
      asked.current = true;
    });
  }, [ready, authenticated, isSolana, wallets.length, createWallet]);

  return null;
}
