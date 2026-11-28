"use client";

import { useCallback, useMemo, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { useWallets, useCreateWallet, useSignAndSendTransaction, useSignTransaction } from "@privy-io/react-auth/solana";
import { Connection, PublicKey, Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import { createAssociatedTokenAccountInstruction, getAccount } from "@solana/spl-token";
import {
  SOLANA, RULES, stakeIx, claimIx, tokenAccount, readMarket, readPrice, needsOwnPrice, toHex, type Terms,
} from "./program";
import { confirmByPolling } from "@/lib/solana/confirm";
import { guestKeypair, signGuestProof, useGuest } from "@/lib/guest";
import { describeChainError, explainChainError } from "./errors";
import type { GuestPurpose } from "@/lib/guestMessage";

/**
 * Staking on Solana from the browser.
 *
 * Three kinds of wallet sign here. A trader signed in with email or a social account has a Privy
 * embedded wallet, which signs without a prompt. One signed in with their own wallet (Phantom,
 * Solflare) approves each transaction there. A guest has a keypair kept in this browser (lib/guest).
 * Above the
 * single `sendSigned` below, nothing cares which: the transaction, the program and the result are
 * the same.
 *
 * The token account may not exist yet, so it is created in the same transaction as the stake rather
 * than in a separate approval step.
 */
export type SolanaStatus = "no-wallet" | "ready";

/**
 * Whether Privy is configured at all.
 *
 * Its hooks throw outside PrivyProvider, and `Providers` renders without one when there is no app
 * id — which is also the case while Next prerenders. This is a build-time constant, so branching on
 * it keeps hook order stable for the life of the process.
 */
const HAS_PRIVY = Boolean(process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim());

export function useSolanaWallet() {
  const guest = useGuest();
  /* eslint-disable react-hooks/rules-of-hooks -- HAS_PRIVY is constant; see above. */
  if (!HAS_PRIVY) {
    return {
      wallet: null,
      address: guest,
      isGuest: guest !== null,
      status: (guest ? "ready" : "no-wallet") as SolanaStatus,
      create: async () => null,
    };
  }
  const { wallets } = useWallets();
  const { createWallet } = useCreateWallet();
  const { authenticated, user } = usePrivy();
  /* eslint-enable react-hooks/rules-of-hooks */
  // Only a wallet linked to the signed-in account is used. A browser wallet can be connected without
  // belonging to it, and the server would refuse to fund it or match its stakes.
  const linked = new Map<string, boolean>(); // address -> is it the trader's own (external) wallet
  for (const a of authenticated ? (user?.linkedAccounts ?? []) : []) {
    if (a.type === "wallet" && a.chainType === "solana") linked.set(a.address, a.walletClientType !== "privy");
  }
  // Signed in with their own wallet: that one wins over any embedded wallet.
  const wallet = wallets.find((w) => linked.get(w.address) === true) ?? wallets.find((w) => linked.has(w.address)) ?? null;
  // A signed-in wallet always wins over a guest key left in this browser.
  const address = wallet?.address ?? guest;
  return {
    wallet,
    address,
    isGuest: !wallet && guest !== null,
    status: (address ? "ready" : "no-wallet") as SolanaStatus,
    create: createWallet,
  };
}

/**
 * Proof, for the server, that this browser controls the wallet it names: a Privy access token for a
 * signed-in trader, or a signed guest message. Routes that spend the treasury require one.
 */
export function useWalletAuth() {
  const { address, isGuest } = useSolanaWallet();
  /* eslint-disable-next-line react-hooks/rules-of-hooks -- HAS_PRIVY is constant; see above. */
  const privy = HAS_PRIVY ? usePrivy() : null;
  return useCallback(
    async (purpose: GuestPurpose): Promise<{ address: string; token?: string; guest?: ReturnType<typeof signGuestProof> } | null> => {
      if (!address) return null;
      if (isGuest) {
        const guest = signGuestProof(purpose);
        return guest ? { address, guest } : null;
      }
      const token = await privy?.getAccessToken().catch(() => null);
      return token ? { address, token } : null;
    },
    [address, isGuest, privy],
  );
}

export interface StakeResult {
  ok: boolean;
  message: string;
  signature?: string;
  /** From sending the signed transaction to the cluster confirming it, in milliseconds. */
  confirmMs?: number;
}

export function useSolanaStake() {
  const { wallet, address, isGuest } = useSolanaWallet();
  /* eslint-disable-next-line react-hooks/rules-of-hooks -- HAS_PRIVY is constant; see above. */
  const { signAndSendTransaction } = HAS_PRIVY ? useSignAndSendTransaction() : { signAndSendTransaction: null };
  /* eslint-disable-next-line react-hooks/rules-of-hooks -- HAS_PRIVY is constant; see above. */
  const { signTransaction } = HAS_PRIVY ? useSignTransaction() : { signTransaction: null };
  const auth = useWalletAuth();
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");

  const connection = useMemo(() => new Connection(SOLANA.rpc, "confirmed"), []);

  /** Whether this browser can sign right now, with whichever wallet it has. */
  const canSign = Boolean(address && (isGuest ? guestKeypair() : wallet && signAndSendTransaction));

  /** Signs and sends with whichever wallet this is, then waits for confirmation. */
  const sendSigned = useCallback(
    async (tx: Transaction): Promise<{ signature: string; confirmMs: number }> => {
      let signature: string;
      const started = performance.now();
      if (isGuest) {
        const kp = guestKeypair();
        if (!kp) throw new Error("The guest session has ended.");
        tx.sign(kp);
        signature = await connection.sendRawTransaction(tx.serialize());
      } else if (wallet && signTransaction && wallet.standardWallet.name !== "Privy") {
        // The trader's own wallet only signs; the app sends it to its own cluster. A wallet left on
        // mainnet would otherwise send a devnet transaction to the wrong network.
        const { signedTransaction } = await signTransaction({
          transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }),
          wallet,
          chain: "solana:devnet",
        });
        signature = await connection.sendRawTransaction(signedTransaction);
      } else {
        if (!wallet || !signAndSendTransaction) throw new Error("No Solana wallet yet.");
        // Privy signs bytes, not a Transaction object, and the cluster is named per call.
        const out = await signAndSendTransaction({
          transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }),
          wallet,
          chain: "solana:devnet",
        });
        // Privy hands back the raw signature bytes; everything else wants base58.
        signature = bs58.encode(out.signature);
      }
      setStep("Confirming");
      await confirmByPolling(connection, signature);
      return { signature, confirmMs: Math.round(performance.now() - started) };
    },
    [isGuest, wallet, signAndSendTransaction, signTransaction, connection],
  );

  const submit = useCallback(
    async (terms: Terms, above: boolean, amountUnits: bigint): Promise<StakeResult> => {
      if (!address || !canSign) return { ok: false, message: "No Solana wallet yet." };
      if (amountUnits < RULES.minStakeUnits) return { ok: false, message: "Below the ten cent minimum." };

      const owner = new PublicKey(address);
      setBusy(true);
      try {
        // The program refuses a price older than its acceptance margin, so a stale sponsored feed
        // has to be replaced rather than waited on.
        //
        // Which devnet feeds stay warm is not a fixed list — whoever was keeping SOL alive can stop
        // at any time, and did. So the decision is made from the price actually on chain right now:
        // fresh enough, use the sponsored account; otherwise post our own first. The receiver
        // verifies the Wormhole signatures either way, so this buys freshness, not trust, and
        // `SELF_POSTED_FEEDS` is only a hint to skip a read we know will be stale.
        // The price check and the balance check are independent, so they go out together: the
        // program allows only ten seconds between a price's publish time and the stake landing, and
        // every second spent before signing comes out of that.
        setStep("Checking the price");
        const ata = tokenAccount(owner);
        const [sponsoredStale, held] = await Promise.all([
          needsOwnPrice(toHex(terms.feedId))
            ? Promise.resolve(true)
            : readPrice(connection, terms.feedId)
                .then((p) => !p || Math.floor(Date.now() / 1000) - p.publishTime > RULES.acceptMarginSeconds)
                .catch(() => true),
          getAccount(connection, ata).then((a) => a.amount).catch(() => null),
        ]);

        // An empty balance is refused here, not sent on: the program would take it from a token
        // account holding nothing and fail with a code nobody can read. A brand-new wallet is the
        // usual cause, and it is told so rather than shown a raw error.
        const balance = held ?? 0n;
        if (balance < amountUnits) {
          return {
            ok: false,
            message: balance === 0n
              ? "Your wallet has no stake tokens yet. They are added a few seconds after you start; if they have not arrived, reload the page."
              : `Not enough: you hold ${(Number(balance) / 1e6).toFixed(2)} and this stake needs ${(Number(amountUnits) / 1e6).toFixed(2)}.`,
          };
        }

        // Two attempts. Posting a price takes a few seconds and signing takes a few more, so a stake
        // can land just past the ten-second margin and be refused as PriceStale — the rule working,
        // but not the trader's fault. The second attempt posts a fresher price and goes straight to
        // signing. Nothing was taken by the first: a refused stake never executes.
        for (let attempt = 0; ; attempt++) {
          let priceUpdate: PublicKey | undefined;
          if (sponsoredStale || attempt > 0) {
            setStep(attempt > 0 ? "Price moved on, posting a fresher one" : "Posting a fresh price");
            const proof = await auth("price");
            if (!proof) return { ok: false, message: "Sign in again to post a fresh price." };
            const res = await fetch("/api/solana/price", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...proof, feedId: toHex(terms.feedId) }),
            }).then((r) => r.json()).catch(() => null);
            if (!res?.ok || !res.priceAccount) {
              return {
                ok: false,
                message: res?.error ?? "The on-chain price for this market is stale and a fresh one could not be posted.",
              };
            }
            priceUpdate = new PublicKey(res.priceAccount);
          }

          setStep("Staking");
          const tx = new Transaction();
          // No token account yet: make it in the same transaction, so this is still one signature.
          if (held === null) tx.add(createAssociatedTokenAccountInstruction(owner, ata, owner, SOLANA.mint));
          tx.add(stakeIx(owner, terms, above, amountUnits, priceUpdate));
          tx.feePayer = owner;
          tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;

          try {
            const { signature, confirmMs } = await sendSigned(tx);
            return { ok: true, message: "Staked on Solana.", signature, confirmMs };
          } catch (e) {
            const why = explainChainError(e);
            if (why.code === "PriceStale" && attempt === 0 && Math.floor(Date.now() / 1000) < Number(terms.closesAt) - 3) {
              console.warn("[tick] stake refused as PriceStale; retrying with a fresher price", why.logs);
              continue;
            }
            throw e;
          }
        }
      } catch (e) {
        const msg = (e as Error).message ?? String(e);
        const why = explainChainError(e);
        // The whole error and the program's own logs, so a failure is diagnosable from the console.
        console.error("[tick] stake failed:", why.code ?? why.runtime ?? "unknown", why.logs, e);
        if (/User rejected|denied/i.test(msg)) return { ok: false, message: "Cancelled." };
        return { ok: false, message: describeChainError(why, msg.split("\n")[0].slice(0, 140)) };
      } finally {
        setBusy(false);
        setStep("");
      }
    },
    [address, auth, canSign, connection, sendSigned],
  );

  const claim = useCallback(
    async (terms: Terms): Promise<StakeResult> => {
      if (!address || !canSign) return { ok: false, message: "No Solana wallet yet." };
      const owner = new PublicKey(address);
      setBusy(true);
      try {
        setStep("Claiming");
        const tx = new Transaction().add(claimIx(owner, terms));
        tx.feePayer = owner;
        tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;
        const { signature, confirmMs } = await sendSigned(tx);
        return { ok: true, message: "Claimed.", signature, confirmMs };
      } catch (e) {
        const why = explainChainError(e);
        console.error("[tick] claim failed:", why.code ?? why.runtime ?? "unknown", why.logs, e);
        return { ok: false, message: describeChainError(why, ((e as Error).message ?? "").split("\n")[0].slice(0, 140)) };
      } finally {
        setBusy(false);
        setStep("");
      }
    },
    [address, canSign, connection, sendSigned],
  );

  /**
   * Asks for demo liquidity: if nobody is on the other side of this market, the server's wallet
   * takes it, so a trader on their own still gets a real win or loss instead of a refund. Disclosed
   * in the UI and the README; the server's wallet shows on the leaderboard as demo liquidity.
   */
  const requestCounter = useCallback(
    async (terms: Terms): Promise<{ ok: boolean; took?: "ABOVE" | "BELOW"; amount?: number; message?: string }> => {
      const body = await auth("counter");
      if (!body) return { ok: false, message: "Not signed in." };
      const res = await fetch("/api/solana/counter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...body,
          terms: { feedId: toHex(terms.feedId), strike: terms.strike.toString(), expo: terms.expo, closesAt: Number(terms.closesAt) },
        }),
      }).then((r) => r.json()).catch(() => null);
      if (!res) return { ok: false, message: "Could not reach the server." };
      if (!res.ok) {
        console.warn("[tick] demo liquidity not added:", res.error);
        return { ok: false, message: res.error };
      }
      return { ok: true, took: res.took, amount: res.amount };
    },
    [auth],
  );

  return { submit, claim, requestCounter, busy, step, address, isGuest, connection, readMarket };
}
