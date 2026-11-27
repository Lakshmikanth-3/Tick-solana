/**
 * Turns whatever a failed Solana send throws into the reason it failed.
 *
 * Privy's Solana stack is built on @solana/kit, whose production errors hide their detail: the message
 * reads "Solana error #-32002; Decode this error by running `npx @solana/errors decode -- -32002
 * '<base64>'`". -32002 is a preflight simulation failure, and the program's own error is in the
 * simulation logs — available as `error.context.logs`, and also inside that base64, which is the
 * context URL-encoded. Both are searched here, along with any `cause`, so the toast can say
 * "the price went stale" instead of a decode command.
 */
export interface ChainError {
  /** The program's error name from Anchor's log, e.g. "PriceStale". */
  code: string | null;
  /** A runtime failure that is not the program's, e.g. "InsufficientFundsForRent". */
  runtime: string | null;
  logs: string[];
}

function decodeBase64(b64: string): string {
  try {
    const bin = typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("binary");
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return "";
  }
}

function safeDecodeURIComponent(s: string): string {
  try { return decodeURIComponent(s); } catch { return s; }
}

/** Every piece of text an error carries: messages, contexts and logs, through its causes. */
function textOf(e: unknown, depth = 0): string[] {
  if (!e || depth > 4) return [];
  const out: string[] = [];
  const err = e as { message?: unknown; context?: Record<string, unknown>; cause?: unknown; logs?: unknown };
  if (typeof err.message === "string") {
    out.push(err.message);
    // The production kit message carries the context as base64 of "key=value&…" with URL-encoded values.
    const encoded = err.message.match(/'([A-Za-z0-9+/=]{16,})'/)?.[1];
    if (encoded) out.push(safeDecodeURIComponent(decodeBase64(encoded)));
  }
  if (err.context && typeof err.context === "object") {
    for (const value of Object.values(err.context)) {
      if (Array.isArray(value)) out.push(...value.map(String));
      else if (value !== undefined && value !== null) out.push(typeof value === "object" ? JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) : String(value));
    }
  }
  if (Array.isArray(err.logs)) out.push(...err.logs.map(String));
  if (err.cause) out.push(...textOf(err.cause, depth + 1));
  return out;
}

const RUNTIME = [
  "InsufficientFundsForRent",
  "InsufficientFundsForFee",
  "insufficient lamports",
  "AccountNotFound",
  "BlockhashNotFound",
  "Blockhash not found",
];

export function explainChainError(e: unknown): ChainError {
  const text = textOf(e);
  const all = text.join("\n");
  const code = all.match(/Error Code: (\w+)/)?.[1] ?? null;
  const runtime = RUNTIME.find((r) => all.includes(r)) ?? null;
  const logs = text.filter((t) => t.startsWith("Program ")).slice(-20);
  return { code, runtime, logs };
}

/** Words for a trader, from the program's own error or the runtime's. */
export function describeChainError(why: ChainError, fallback: string): string {
  switch (why.code) {
    case "PriceStale": return "The price moved on before the stake landed. Try again.";
    case "WindowClosed": return "That window closed before the stake landed. Nothing was taken.";
    case "StakeTooSmall": return "Below the ten cent minimum.";
    case "AlreadySettled": return "That market has already settled.";
    case "WrongMint": return "That market uses a different stake token.";
    case "AlreadyClaimed": return "Already claimed.";
    case "NotSettled": return "That market has not settled yet.";
  }
  switch (why.runtime) {
    case "InsufficientFundsForRent":
    case "InsufficientFundsForFee":
    case "insufficient lamports":
      return "Not enough SOL for fees. Reload the page to top up your wallet.";
    case "BlockhashNotFound":
    case "Blockhash not found":
      return "The network moved on before the transaction landed. Try again.";
  }
  if (why.code) return `Refused by the program: ${why.code}.`;
  return fallback;
}
