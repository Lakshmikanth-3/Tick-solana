import { PublicKey } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { verifyAccessToken, linkedAccountsOf, ownsWallet } from "@/lib/server/privyAuth";
import { GUEST_PROOF_MAX_AGE_S, guestMessage, type GuestProof, type GuestPurpose } from "@/lib/guestMessage";

/**
 * Who is asking, for the routes that spend the treasury on someone's behalf.
 *
 * Either a Privy access token whose account owns the address, or a guest proof: an ed25519 signature
 * by the address itself over a short, purpose-bound, expiring message. Either way the caller has to
 * hold the wallet they name, so nobody can point our treasury at an arbitrary address.
 *
 * What a guest proof does NOT stop is somebody generating many keypairs. That is the price of letting
 * a visitor in without an account; it is limited by a per-address check in each route and, for
 * guests, a small per-IP allowance (`guestAllowance`).
 */
export type AuthResult =
  | { ok: true; address: string; kind: "privy" | "guest" }
  | { ok: false; status: number; error: string };

export interface AuthBody {
  address?: string;
  token?: string;
  guest?: GuestProof;
}

function isAddress(s: string) {
  try { return new PublicKey(s).toBase58() === s; } catch { return false; }
}

export async function authorizeWallet(body: AuthBody, purpose: GuestPurpose): Promise<AuthResult> {
  const address = body.address;
  if (!address || !isAddress(address)) return { ok: false, status: 400, error: "Not a Solana address." };

  if (body.guest) {
    const { message, signature } = body.guest;
    const parts = typeof message === "string" ? message.split(":") : [];
    const ts = Number(parts[3]);
    if (parts.length !== 4 || message !== guestMessage(purpose, address, ts)) {
      return { ok: false, status: 401, error: "That guest proof is for something else." };
    }
    if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > GUEST_PROOF_MAX_AGE_S) {
      return { ok: false, status: 401, error: "That guest proof has expired. Reload and try again." };
    }
    let valid = false;
    try {
      valid = ed25519.verify(
        Uint8Array.from(Buffer.from(signature, "base64")),
        new TextEncoder().encode(message),
        new PublicKey(address).toBytes(),
      );
    } catch {
      valid = false;
    }
    return valid ? { ok: true, address, kind: "guest" } : { ok: false, status: 401, error: "The guest signature does not match that address." };
  }

  if (body.token) {
    const appId = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim();
    const secret = process.env.PRIVY_APP_SECRET?.trim();
    if (!appId || !secret) return { ok: false, status: 503, error: "Privy is not configured." };
    const did = await verifyAccessToken(body.token, appId);
    if (!did) return { ok: false, status: 401, error: "Sign in again." };
    const accounts = await linkedAccountsOf(did, appId, secret);
    if (!accounts) return { ok: false, status: 502, error: "Could not check that wallet." };
    if (!ownsWallet(accounts, address, "solana")) return { ok: false, status: 403, error: "That wallet is not on your account." };
    return { ok: true, address, kind: "privy" };
  }

  return { ok: false, status: 401, error: "Sign in, or start a guest session." };
}

/**
 * A small per-IP allowance for guest requests, per server instance.
 *
 * Serverless instances do not share memory, so this is a speed bump rather than a wall. It is enough
 * to stop one browser looping a script against a warm instance; a determined abuser with many IPs can
 * still drain the devnet treasury, which is a known limitation (see the README).
 */
const seen = new Map<string, number[]>();
export function guestAllowance(req: Request, key: string, perHour: number): boolean {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const id = `${key}:${ip}`;
  const now = Date.now();
  const recent = (seen.get(id) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= perHour) {
    seen.set(id, recent);
    return false;
  }
  recent.push(now);
  seen.set(id, recent);
  if (seen.size > 5000) seen.delete(seen.keys().next().value as string);
  return true;
}
