# Demo videos

## Main video (hard limit 3:00; this script is 2:40)

Record at 1080p, one browser window, no debug banner, no bookmarks bar. Do a practice run first: a round
takes about 30 seconds, so cut the waiting in the edit. Have a funded guest session ready as a spare.

| Time | On screen | Say |
|---|---|---|
| 0:00–0:15 | Landing page | "Will SOL be above this price in thirty seconds? Tick is a prediction market where that question opens, settles and pays out on Solana in about half a minute. No order book: the two pools are the market." |
| 0:15–0:30 | `/trade`, click **Try as a guest** | "No sign-up. That is a real devnet wallet, funded for me." |
| 0:30–0:50 | Tap **Above**; hold on the confirmation toast | "My stake is on chain, confirmed in under a second or two. Read the time on screen. Since I'm alone, a clearly labelled demo liquidity wallet takes the other side." |
| 0:50–1:10 | Countdown to the result card (cut the wait) | "The window closes. Anyone can settle it, and gets paid to. The price comes from Pyth, and the program refuses anything not published within twenty seconds of the close." |
| 1:10–1:35 | Open **Proof**; scroll; click one Explorer link | "Don't trust me. This market's address is derived from its terms. Here is the price account that settled it, how many seconds from the close it was published, the payout arithmetic, and every transaction." |
| 1:35–1:55 | `/leaderboard`, fairness panel | "Leaderboard and fairness numbers are read straight from the program. No database. We even show the half of the fee our v1 program strands, and how v2 fixes it." |
| 1:55–2:20 | Agent run, spectator screen | "An AI agent can play it too: its own wallet, fixed spending limits, every call a real market. This is its screen." |
| 2:20–2:40 | Architecture slide or README | "Why Solana: a thirty-second market needs stakes that land inside a ten-second price window, cheap enough for ten cents, with each trader in their own account. Built by a team of four. The program is on devnet; the address is in the README." |

Say "under a second" only if your recorded toast shows it. Read the real number.

**Record the spare takes:** one winning round and one losing round. A loss is a fine demo; a refund is not.

## Byte video (short, about 60–90 seconds)

1. The Byte arena playing Tick, with the avatar narrating one full round.
2. The result on the spectator screen.
3. The round's proof page and one Explorer transaction.

## Checklist before upload

- [ ] Under 3:00 on the player's own timer
- [ ] No keys, `.env` files, emails or dashboards visible
- [ ] Program address visible at least once
- [ ] Link works in a private window without signing in
