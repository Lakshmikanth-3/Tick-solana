import { NextResponse } from "next/server";
import { readState, startRun } from "@/lib/server/byte";
import { guestAllowance } from "@/lib/server/auth";
import { byteFailure, originOf } from "@/lib/server/byteHttp";

/** Opens a run: a new agent wallet with its bankroll. One call, no signup. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RUNS_PER_HOUR = 20;

export async function POST(req: Request) {
  if (!guestAllowance(req, "byte", RUNS_PER_HOUR)) {
    return NextResponse.json({ error: "Too many new runs from this address. Try again later." }, { status: 429 });
  }
  try {
    const { runId, apiKey } = await startRun();
    return NextResponse.json({ apiKey, ...(await readState(runId, originOf(req))) });
  } catch (e) {
    return byteFailure(e);
  }
}
