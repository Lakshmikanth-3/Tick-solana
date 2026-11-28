# Demo videos

## Main video (must be under 3:00; this script is about 2:45)

Record at 1080p with no bookmarks bar, in a fresh private window. Open on `/trade` with the price and
strike visible. Zoom to about 125% for the proof page. Do one practice round, cut the waiting in the
edit, and keep a second complete take as a backup.

| Time | Segment | On screen | Say |
|---|---|---|---|
| 0:00–0:08 | Hook | `/trade`, price and strike | "Checking SOL's price? Turn your hunch into a 30-second call, then verify the payout yourself on Solana." |
| 0:08–0:16 | Disclosure | Click **Try as a guest** | "I'm entering solo; the original was another developer's work. Details in the README." |
| 0:16–0:25 | Stake | Select **1m**, tap **Above** | "I'll use the one-minute market. Test tokens, no sign-up." |
| 0:25–0:50 | Confirmation | Confirmation and demo wallet message | "Confirmed on Solana. I'm alone, so the app's labelled demo wallet takes the other side." |
| 0:50–1:15 | Close | Countdown (waiting cut), result | "A Pyth price decides." Then what happened: "The winnings are claimed to my wallet automatically," or "My stake goes to the winning side, minus the fee." |
| 1:15–1:22 | Proof | Open **Proof** | "This is the proof for the market I just played." |
| 1:22–1:30 | | Settlement price and the rule | "Here's the settlement price and my strike. Above wins only if the price is strictly higher." |
| 1:30–1:39 | | Pools and payout | "Here's the calculation: both pools, the fee, and what winners get. Half the fee stays locked, a limitation shown openly." |
| 1:39–1:43 | | Positions, **demo liquidity** | "This other position is our labelled demo wallet." |
| 1:43–1:50 | | Open the settle transaction | "And here's settlement on Solana Explorer. Check it yourself." |
| 1:50–2:00 | Architecture | README diagram | "A Next.js app, an Anchor program holding the stakes, and Pyth prices." |
| 2:00–2:12 | Agent bonus (optional) | A recorded agent run | "Bonus: an agent can play five rounds through our API." If the run is scripted, add: "This run uses a scripted player, not an AI." |
| 2:12–2:28 | Limits | README known limitations | "Devnet only. Real demand is unproven, and one wallet can upgrade the program." |
| 2:28–2:35 | Provenance | README provenance | "I'm Lakshmikanth S. Much of this was built before the hackathon. The README says what and when." |
| 2:35–2:45 | Closing line | Proof page or repository | "Solana lets a program hold the stakes and pay by public rules, quickly enough for short markets, so you can check each result instead of taking my word." |

Narrate only what is on screen: use one market from stake to proof, and read the real result. Leave the
agent segment out if you have no recorded run. The buttons lock for a window's last 15 seconds.

## Byte video (short, about 60–90 seconds)

1. The Byte arena playing Tick, with the avatar narrating one full round.
2. The result on the spectator screen.
3. The round's proof page and one Explorer transaction.

## Checklist before upload

- [ ] Under 3:00 on the player's own timer
- [ ] No keys, `.env` files, emails or dashboards visible
- [ ] Program address visible at least once
- [ ] Link works in a private window without signing in
