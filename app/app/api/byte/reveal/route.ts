import { NextResponse } from "next/server";
import { reveal, runFromRequest } from "@/lib/server/byte";
import { byteFailure, originOf } from "@/lib/server/byteHttp";

/** Settles the open round on Solana once its window has closed, and collects the payout. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    return NextResponse.json(await reveal(runFromRequest(req), originOf(req)));
  } catch (e) {
    return byteFailure(e);
  }
}
