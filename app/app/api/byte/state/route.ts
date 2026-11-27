import { NextResponse } from "next/server";
import { readState, runFromRequest } from "@/lib/server/byte";
import { byteFailure, originOf } from "@/lib/server/byteHttp";

/** The whole state of a run, read from chain. Reading it changes nothing. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    return NextResponse.json(await readState(runFromRequest(req), originOf(req)));
  } catch (e) {
    return byteFailure(e);
  }
}
