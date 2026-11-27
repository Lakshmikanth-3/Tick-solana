import { NextResponse } from "next/server";
import { authorizeWallet, guestAllowance, type AuthBody } from "@/lib/server/auth";
import { postPriceUpdate, treasury } from "@/lib/server/postPrice";

/**
 * Posts a fresh Pyth price on Solana, for feeds nobody else is keeping alive.
 *
 * The stake path calls this when the sponsored feed account is older than the program's ten-second
 * margin. See lib/server/postPrice for why that is safe and why it is needed.
 *
 * The posted account is ephemeral in intent: the caller gets back an address that is only good for
 * the stake it is about to make.
 *
 * Every post spends the treasury's SOL, so the caller has to prove they hold a wallet
 * (lib/server/auth), and guests have an hourly allowance.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GUEST_POSTS_PER_HOUR = 120;

export async function POST(req: Request) {
  const payer = treasury();
  if (!payer) return NextResponse.json({ error: "Solana posting is not configured." }, { status: 503 });

  let body: AuthBody & { feedId?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad request." }, { status: 400 }); }

  const auth = await authorizeWallet(body, "price");
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (auth.kind === "guest" && !guestAllowance(req, "price", GUEST_POSTS_PER_HOUR)) {
    return NextResponse.json({ error: "Price posting is rate limited for guests. Try again later." }, { status: 429 });
  }
  const feedId = body.feedId?.replace(/^0x/, "");
  if (!feedId || !/^[0-9a-f]{64}$/i.test(feedId)) {
    return NextResponse.json({ error: "Not a feed id." }, { status: 400 });
  }

  try {
    // Always the latest: a stake needs a price from the last ten seconds. Settlement posts the
    // price at the close itself, directly, and never comes through here.
    const { priceAccount, signatures } = await postPriceUpdate(payer, feedId);
    return NextResponse.json({ ok: true, priceAccount, signatures });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message.split("\n")[0].slice(0, 180) }, { status: 502 });
  }
}
