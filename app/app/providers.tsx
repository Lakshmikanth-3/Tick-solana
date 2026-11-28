"use client";

import { useEffect } from "react";
import { PrivyProvider, usePrivy } from "@privy-io/react-auth";
import { toSolanaWalletConnectors } from "@privy-io/react-auth/solana";
import { usePathname } from "next/navigation";
import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";
import { AuthDialog } from "@/components/AuthDialog";
import { SolanaWalletGuard } from "@/components/SolanaWalletGuard";
import { SolanaFunding } from "@/components/SolanaFunding";
import { clearMarks, readMarks, shouldEndSession } from "@/lib/authSession";
import { SOLANA } from "@/lib/solana/program";

/**
 * The Solana RPC Privy signs against.
 *
 * Without this, Privy has no endpoint for `solana:devnet`, and the first thing that needs one fails
 * with "No RPC configuration found for chain solana:devnet" — which is what stopped every stake. It
 * is built once at module scope because the provider reads it on every render and a fresh client
 * each time would reconnect the websocket.
 */
const WS_RPC = SOLANA.rpc.replace(/^http/, "ws");
/** Lets Privy find wallets installed in the browser, such as Phantom and Solflare. Without it the
 *  "Use a wallet" option listed no Solana wallet at all. */
const SOLANA_CONNECTORS = toSolanaWalletConnectors({ shouldAutoConnect: true });

const SOLANA_RPCS = {
  "solana:devnet": {
    rpc: createSolanaRpc(SOLANA.rpc),
    rpcSubscriptions: createSolanaRpcSubscriptions(WS_RPC),
    blockExplorerUrl: "https://explorer.solana.com",
  },
} as const;

/**
 * Privy: email/passkey login -> an embedded Solana wallet, no extension required.
 *
 * NEXT_PUBLIC_PRIVY_APP_ID is intentionally public — Privy app IDs are not secrets,
 * unlike OPERATOR_PK and PYTH_API_KEY which stay server-only. Get one at
 * https://dashboard.privy.io, then set it in app/.env.local.
 *
 * `createOnLogin: "users-without-wallets"` means someone who already has a Solana wallet
 * connects that instead of getting a redundant embedded one, so the address that signs is
 * the one they recognise.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  // A value pasted on Windows can carry a trailing CR, which Privy rejects as an invalid id.
  const appId = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim();
  // The spectator screen is watched inside another site's frame: it signs nothing and asks for no
  // login, so it is rendered without the wallet provider at all.
  const spectator = usePathname()?.startsWith("/byte/watch");
  if (spectator) return <>{children}</>;

  // No app id configured: render children directly rather than a broken provider. The app still
  // builds and renders in this state; it simply cannot sign.
  if (!appId) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        "NEXT_PUBLIC_PRIVY_APP_ID is not set, so login and signing are disabled. " +
          "Get an app id at dashboard.privy.io " +
          "and set it in app/.env.local to enable email/passkey onboarding."
      );
    }
    return <>{children}</>;
  }

  return (
    <PrivyProvider
      appId={appId}
      config={{
        appearance: {
          theme: "light",
          walletChainType: "solana-only",
          // Wallets found in this browser first, then the common Solana ones. The default list is
          // built around Ethereum wallets.
          walletList: ["detected_solana_wallets", "phantom", "solflare", "backpack"],
        },
        // Which cluster the embedded wallet signs for. See SOLANA_RPCS.
        solana: { rpcs: SOLANA_RPCS },
        externalWallets: { solana: { connectors: SOLANA_CONNECTORS } },
        embeddedWallets: {
          // No confirmation modal on every transaction. The embedded wallet signs
          // silently, which is what makes a stake one tap. External wallets such as
          // Phantom still prompt, because their extension owns that UI.
          showWalletUIs: false,
          solana: {
            createOnLogin: "users-without-wallets",
          },
        },
        // Each social method must also be switched on under Login methods in the Privy
        // dashboard, or Privy rejects it. Any of these can be linked to one account later
        // from the profile page, so a trader is one person across all of them.
        loginMethods: ["google", "passkey", "email", "twitter", "wallet"],
      }}
    >
      <SessionGuard />
      <SolanaWalletGuard />
      <SolanaFunding />
      <AuthDialog />
      {children}
    </PrivyProvider>
  );
}

/**
 * Ends a signed-in session that nobody asked to keep. Privy restores its session on every
 * load, so without this opening Tick put you straight into a signed-in app. A session is
 * kept only if it was started in this browser session or with "Remember me"
 * (lib/authSession); anything else, such as one left over from before, is ended here.
 */
function SessionGuard() {
  const { ready, authenticated, logout } = usePrivy();
  useEffect(() => {
    if (!ready || !authenticated) return;
    if (shouldEndSession({ authenticated, ...readMarks() })) {
      clearMarks();
      void logout();
    }
  }, [ready, authenticated, logout]);
  return null;
}
