/** Formatting shared by the server-rendered chain pages. */

export const tokens = (n: number, digits = 2) =>
  n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const signed = (n: number) => `${n >= 0 ? "+" : "−"}${tokens(Math.abs(n))}`;

export const price = (n: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: n > 1000 ? 2 : 4, maximumFractionDigits: n > 1000 ? 2 : 4 });

export const short = (address: string, n = 4) => `${address.slice(0, n)}…${address.slice(-n)}`;

export const when = (unixSeconds: number) =>
  new Date(unixSeconds * 1000).toLocaleString("en-GB", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "UTC",
  }) + " UTC";

export const explorer = (kind: "tx" | "address", id: string) =>
  `https://explorer.solana.com/${kind}/${id}?cluster=devnet`;
