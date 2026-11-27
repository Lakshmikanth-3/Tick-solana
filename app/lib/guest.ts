"use client";

import { useSyncExternalStore } from "react";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { guestMessage, type GuestProof, type GuestPurpose } from "@/lib/guestMessage";

/**
 * Guest mode: trade without signing up.
 *
 * A judge, or anyone curious, should be able to see a real market resolve without creating an
 * account first. A guest is a Solana keypair generated in this browser and kept in localStorage. It
 * signs its own transactions, so every stake is a real devnet transaction from a real wallet; it
 * simply has no login behind it.
 *
 * The trade-off is plain: the key lives in this browser and nowhere else. Clearing site data loses the
 * wallet, and anything with access to this browser's storage can use it. That is acceptable for
 * devnet tokens with no value, and the UI says so. Signing up keeps a wallet across devices.
 */
const KEY = "tick.guest.v1";
const listeners = new Set<() => void>();
let current: Keypair | null | undefined; // undefined: not read from storage yet

function read(): Keypair | null {
  if (current !== undefined) return current;
  try {
    const raw = localStorage.getItem(KEY);
    current = raw ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw) as number[])) : null;
  } catch {
    current = null;
  }
  return current;
}

const emit = () => listeners.forEach((l) => l());

/** The guest keypair, or null. Browser only. */
export function guestKeypair(): Keypair | null {
  return typeof window === "undefined" ? null : read();
}

/** Starts a guest session, reusing this browser's key if it already has one. */
export function startGuest(): Keypair {
  const kp = read() ?? Keypair.generate();
  try {
    localStorage.setItem(KEY, JSON.stringify(Array.from(kp.secretKey)));
  } catch {
    /* blocked storage: the session lasts until the tab closes */
  }
  current = kp;
  emit();
  return kp;
}

/** Ends the guest session and deletes the key from this browser. */
export function endGuest() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing stored */
  }
  current = null;
  emit();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** The guest address, or null. Stable between renders, so it is safe as a store snapshot. */
export function useGuest(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => read()?.publicKey.toBase58() ?? null,
    () => null,
  );
}

/** A signed, expiring statement that this browser holds the guest key, for one purpose. */
export function signGuestProof(purpose: GuestPurpose): GuestProof | null {
  const kp = guestKeypair();
  if (!kp) return null;
  const message = guestMessage(purpose, kp.publicKey.toBase58(), Math.floor(Date.now() / 1000));
  // A Solana secret key is the 32-byte ed25519 seed followed by the public key.
  const signature = ed25519.sign(new TextEncoder().encode(message), kp.secretKey.slice(0, 32));
  let binary = "";
  for (const b of signature) binary += String.fromCharCode(b);
  return { message, signature: btoa(binary) };
}
