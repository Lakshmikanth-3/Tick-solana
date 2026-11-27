import { NextResponse } from "next/server";
import { predict, runFromRequest } from "@/lib/server/byte";
import { byteFailure, originOf } from "@/lib/server/byteHttp";

/** Calls the next round ABOVE or BELOW. Refused, in words, if a round is already open. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    const runId = runFromRequest(req);
    const body = (await req.json().catch(() => ({}))) as { side?: unknown; round?: unknown };
    const side = String(body.side ?? "").trim().toUpperCase();
    if (side !== "ABOVE" && side !== "BELOW") {
      return NextResponse.json({ error: 'side must be "ABOVE" or "BELOW".' }, { status: 400 });
    }
    const round = Number(body.round);
    return NextResponse.json(await predict(runId, side, Number.isInteger(round) && round > 0 ? round : null, originOf(req)));
  } catch (e) {
    return byteFailure(e);
  }
}
