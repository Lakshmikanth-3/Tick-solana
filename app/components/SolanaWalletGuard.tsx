"use client";

import { useEffect, useRef } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { useWallets, useCreateWallet, useStandardWallets } from "@privy-io/react-auth/solana";

/**
 * Makes sure a signed-in account has a Solana wallet.
 *
 * Privy creates an embedded wallet on login when the dashboard's `create_on_login` says so, and ours
 * now does, so this normally finds one already there and asks for nothing. It remains as a backstop
 * for an account that signed in before that setting was on, or whose creation failed: the client can
 * still ask for the wallet, with no UI of its own.
 */
export function SolanaWalletGuard() {
  const { ready, authenticated, user } = usePrivy();
  const { wallets: installed } = useStandardWallets();
  const reconnected = useRef(new Set<string>());
  const { wallets } = useWallets();
  const { createWallet } = useCreateWallet();
  const asked = useRef(false);

  useEffect(() => {
    if (!ready || !authenticated) return;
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
  }, [ready, authenticated, wallets.length, createWallet]);

  // A trader who signed in with their own wallet has to be reconnected to it after a reload. Privy
  // does not always do that, and the app then fell back to another wallet, so their stakes seemed to
  // vanish. A silent connect never prompts: a wallet that has not approved this site just says no.
  useEffect(() => {
    if (!ready || !authenticated) return;
    const missing = (user?.linkedAccounts ?? []).some((a) =>
      a.type === "wallet" && a.chainType === "solana" && a.walletClientType !== "privy" && !wallets.some((w) => w.address === a.address));
    if (!missing) return;
    for (const wallet of installed) {
      const connect = (wallet.features as Record<string, unknown>)["standard:connect"] as
        { connect: (input: { silent: boolean }) => Promise<unknown> } | undefined;
      if (wallet.name === "Privy" || !connect || reconnected.current.has(wallet.name)) continue;
      reconnected.current.add(wallet.name);
      void connect.connect({ silent: true }).catch(() => {});
    }
  }, [ready, authenticated, user, wallets, installed]);

  return null;
}
