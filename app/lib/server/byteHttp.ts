import { NextResponse } from "next/server";
import { ByteError } from "@/lib/server/byte";

export const originOf = (req: Request) => new URL(req.url).origin;

/** Errors in words, which an agent can act on; internals stay in the server log. */
export function byteFailure(e: unknown) {
  if (e instanceof ByteError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error("[tick] byte route failed:", e);
  return NextResponse.json(
    { error: "Solana devnet did not answer in time. Nothing is lost: read the state, then try again." },
    { status: 503 },
  );
}
