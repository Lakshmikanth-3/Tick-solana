/**
 * What a guest signs to prove it holds the key for an address.
 *
 * Shared by the browser, which signs, and the server, which verifies. The purpose is part of the
 * message so a signature made to claim starting tokens cannot be replayed to ask for demo liquidity,
 * and the timestamp makes it expire.
 */
export type GuestPurpose = "fund" | "counter" | "price";

export const GUEST_PROOF_MAX_AGE_S = 300;

export const guestMessage = (purpose: GuestPurpose, address: string, unixSeconds: number) =>
  `tick:${purpose}:${address}:${unixSeconds}`;

export interface GuestProof {
  message: string;
  /** ed25519 signature over `message`, base64. */
  signature: string;
}
