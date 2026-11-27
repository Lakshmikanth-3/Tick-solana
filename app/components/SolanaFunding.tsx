"use client";

import { useEffect, useRef, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { useWalletAuth } from "@/lib/solana/useSolanaStake";
import { Gift, X } from "@phosphor-icons/react";
import { useSolanaWallet } from "@/lib/solana/useSolanaStake";

/**
 * Gives a new trader — signed in, or a guest — their first stake tokens and the SOL for fees,
 * once, and says so.
 *
 * Without this a new wallet is empty and every stake fails, which a first-time visitor reads as a
 * broken app. The server decides everything (see api/solana/fund): it checks that the caller controls
 * the address — a Privy account that owns it, or a guest's signature — and only then mints. This
 * just asks, as soon as a wallet exists.
 *
 * The wallet appears on the client a moment before Privy's backend lists it against the account,
 * so an early "not on your account" is expected rather than final: it is retried with a short
 * backoff. A settled answer (given, or already given) is remembered in this browser; a failure is
 * not, so the next visit tries again.
 */
const RETRY_MS = [1500, 3000, 6000, 10000];

export function SolanaFunding() {
  const { ready, authenticated } = usePrivy();
  const { address, isGuest } = useSolanaWallet();
  const authFor = useWalletAuth();
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const asked = useRef(new Set<string>());
  // Only unmounting stops the attempt. The request loop must NOT be tied to this effect's cleanup:
  // if Privy returns a new `getAccessToken` on some render the effect re-runs, and a cleanup that
  // cancelled the loop would be followed by the `asked` guard refusing to start another, so funding
  // would silently never happen.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    // A guest needs no Privy session; a signed-in trader does.
    if (!address || (!isGuest && (!ready || !authenticated))) return;
    // Once per page load, not once per browser forever: a wallet that has spent its SOL on rent
    // needs topping up again, and the server answers "already funded" cheaply when it does not.
    const key = `tick.solana.funded.${address}`;
    if (asked.current.has(key)) return;
    asked.current.add(key);

    void (async () => {
      for (let attempt = 0; attempt <= RETRY_MS.length; attempt++) {
        if (!alive.current) return;
        try {
          const proof = await authFor("fund");
          if (proof) {
            const res = await fetch("/api/solana/fund", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(proof),
            });
            const body = (await res.json().catch(() => ({}))) as {
              ok?: boolean; already?: boolean; units?: string; lamports?: number; error?: string;
            };
            if (body.ok) {
              if (!body.already && alive.current) {
                // Say what was actually added: tokens, SOL for fees, or both.
                const tokens = body.units ? `${(Number(body.units) / 1e6).toFixed(2)} stake tokens` : null;
                const sol = body.lamports ? "a little SOL for fees" : null;
                const what = [tokens, sol].filter(Boolean).join(" and ");
                if (what) setNote({ text: `${what.charAt(0).toUpperCase()}${what.slice(1)} ${tokens && sol ? "are" : tokens ? "are" : "is"} in your wallet.`, bad: false });
              }
              return;
            }
            // Not being able to fund is worth knowing about; a silent failure here reads as a
            // broken app a minute later, when the first stake is refused for an empty balance.
            console.warn("[tick] funding attempt", attempt + 1, "failed:", res.status, body.error);
            // Rate limited: say why, and leave it marked as asked so nothing asks again on this page.
            if (res.status === 429) {
              if (alive.current) setNote({ text: body.error ?? "Too many requests. Try again later.", bad: true });
              return;
            }
            // The server is unconfigured or refusing outright: retrying cannot help.
            if (res.status === 503 || res.status === 400) break;
          }
        } catch (e) {
          console.warn("[tick] funding attempt", attempt + 1, "errored:", (e as Error).message);
        }
        if (attempt < RETRY_MS.length) await new Promise((r) => setTimeout(r, RETRY_MS[attempt]));
      }
      // The key stays marked, so a re-render cannot start the loop again; a reload tries afresh.
      if (alive.current) {
        setNote({
          text: "Could not add your starting tokens. Reload to try again — you need them to place a stake.",
          bad: true,
        });
      }
    })();

  }, [ready, authenticated, address, isGuest, authFor]);

  useEffect(() => {
    if (!note || note.bad) return;
    const t = setTimeout(() => setNote(null), 9000);
    return () => clearTimeout(t);
  }, [note]);

  if (!note) return null;
  return (
    <div className={`gift-toast ${note.bad ? "is-bad" : ""}`} role={note.bad ? "alert" : "status"}>
      <Gift weight="fill" />
      <span>{note.text}</span>
      <button type="button" aria-label="Dismiss" onClick={() => setNote(null)}><X weight="bold" /></button>
    </div>
  );
}
