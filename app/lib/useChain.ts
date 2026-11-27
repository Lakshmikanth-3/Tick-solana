"use client";

/**
 * Which chain a trade executes on.
 *
 * Tick runs on Solana. The thirty-second window, the Pyth feed, the parimutuel rules and the
 * permissionless settlement all live in the Anchor program; there is no second venue to choose
 * between, so this is a constant rather than a stored preference. The hook shape is kept so call
 * sites read the same as before, and so the chain stays a single named thing rather than a literal
 * scattered through the app.
 */
export type Chain = "solana";

export const CHAIN: Chain = "solana";

/** Kept as a no-op: there is nothing to switch to. */
export function setChain(_next: Chain) {}

export function useChain() {
  return { chain: CHAIN, setChain, toggle: () => {}, isSolana: true as const };
}

export const CHAIN_LABEL: Record<Chain, string> = {
  solana: "Solana devnet",
};
