import type { Connection, Keypair, Transaction } from "@solana/web3.js";

/** Signs, sends and waits for a transaction, the first signer paying the fee. */
export async function sendAndPoll(connection: Connection, tx: Transaction, signers: Keypair[]): Promise<string> {
  const signature = await connection.sendTransaction(tx, signers, { preflightCommitment: "confirmed" });
  await confirmByPolling(connection, signature);
  return signature;
}

/**
 * Waits until a sent transaction is confirmed, by asking for its status every half second.
 *
 * `confirmTransaction` waits on a websocket notification, which on devnet endpoints can arrive
 * seconds after the transaction has landed. In a thirty second market those seconds matter. This
 * also throws when the transaction landed but failed, which must never be reported as a success.
 */
export async function confirmByPolling(connection: Connection, signature: string, timeoutMs = 30_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    // A failed read is not a failed transaction: ask again.
    const status = await connection.getSignatureStatuses([signature]).then((r) => r.value[0]).catch(() => null);
    if (status?.err) throw new Error(`Transaction ${signature} failed: ${JSON.stringify(status.err)}`);
    if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Transaction ${signature} was not confirmed in ${timeoutMs / 1000} seconds.`);
}
