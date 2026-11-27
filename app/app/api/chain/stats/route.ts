import { NextResponse } from "next/server";
import { leaderboard } from "@/lib/server/chain";

/** Totals for the landing page, read from the program's accounts (see lib/server/chain). */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { totals } = await leaderboard();
    return NextResponse.json(totals, { headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=60" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message.slice(0, 160) }, { status: 502 });
  }
}
