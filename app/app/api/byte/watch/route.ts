import { NextResponse } from "next/server";
import { isRunId, readState } from "@/lib/server/byte";
import { byteFailure, originOf } from "@/lib/server/byteHttp";

/** The spectator's read-only view of a run. The run id is public; moving needs the apiKey. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cache = new Map<string, { at: number; body: unknown }>();

export async function GET(req: Request) {
  const run = new URL(req.url).searchParams.get("run") ?? "";
  if (!isRunId(run)) return NextResponse.json({ error: "Unknown run." }, { status: 404 });
  // Many viewers, one chain read: spectators must not be able to rate-limit the game.
  const hit = cache.get(run);
  if (hit && Date.now() - hit.at < 2_000) return NextResponse.json(hit.body);
  try {
    const body = await readState(run, originOf(req));
    cache.set(run, { at: Date.now(), body });
    if (cache.size > 200) cache.delete(cache.keys().next().value as string);
    return NextResponse.json(body);
  } catch (e) {
    return byteFailure(e);
  }
}
