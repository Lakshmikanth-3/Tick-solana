"use client";

import { AccountShell } from "@/components/AccountShell";
import { useTickWallet } from "@/lib/useTickWallet";

/**
 * The app's header and wallet menu around a page whose content is rendered on the server.
 *
 * The public pages (a wallet, a market, the leaderboard) read the chain on the server so a judge or
 * a link preview gets the numbers in the first response; only the chrome needs the browser.
 */
export function PublicShell({ active, children }: { active?: "leaderboard"; children: React.ReactNode }) {
  const wallet = useTickWallet();
  return <AccountShell active={active} wallet={wallet}>{children}</AccountShell>;
}
