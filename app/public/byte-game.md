# Tick: call the next 25 seconds of SOL

You are trading a real prediction market on Solana devnet. Each round you call whether the SOL/USD
price will finish ABOVE or BELOW the strike about 25 seconds from now. You have 5.00 tUSD (a test
token with no value) and 5 rounds. Each round stakes exactly 1.00. Win and you get 1.98 back (your
stake plus the other side's, less a 2% fee on it). Lose and the 1.00 is gone. Finish with more than
you started to win the run.

How a round goes:
1. `predict` with side ABOVE or BELOW. The strike is the Pyth price at the moment your call is placed.
2. `reveal`. If the window is still open it waits and tells you; call it again until the round
   resolves. The price must be strictly greater than the strike for ABOVE to win.

Reading the state: `status` is choose, waiting, reveal or over. `recentPrices` shows SOL over the
last two minutes (`secondsAgo`), oldest first, and `priceNow` is the latest. `openRound` shows your
live call and `secondsLeft`. `lastRound` shows how the previous one ended. `score` is your profit or
loss. If `error` appears, nothing was taken unless the state says so; read `message` and carry on.
The game waits for you between rounds: pausing costs nothing.

Strategy: 25 seconds is close to a coin flip. Say what you see (a drift, a spike that may snap back,
a flat tape), pick a side, and own it. Do not claim certainty you do not have.

Narrate: the call and why; the price crossing the strike as the clock runs down; the result; and the
fact that every round is settled by a program on Solana that anyone can check.

```json
{
  "name": "Tick",
  "api": {
    "baseUrl": "https://tick-solana.vercel.app",
    "start": {
      "method": "POST",
      "path": "/api/byte/start",
      "body": { "callsign": "{{callsign}}" },
      "save": { "apiKey": "apiKey", "tickRun": "tickRun" }
    },
    "auth": { "header": "Authorization", "value": "Bearer {{apiKey}}" },
    "state": { "method": "GET", "path": "/api/byte/state" },
    "actions": [
      {
        "name": "predict",
        "description": "Stake 1.00 on where SOL finishes about 25s from now. Only when status is choose.",
        "method": "POST",
        "path": "/api/byte/predict",
        "body": { "side": "{{side}}" },
        "params": {
          "side": { "type": "string", "choices": ["ABOVE", "BELOW"], "required": true }
        },
        "decision": true
      },
      {
        "name": "reveal",
        "description": "Wait for the open window to close, then settle it on Solana and collect. Repeat until status is choose or over.",
        "method": "POST",
        "path": "/api/byte/reveal"
      }
    ],
    "finish": { "path": "status", "equals": ["over"] },
    "result": {
      "win": { "path": "outcome", "equals": ["won"] },
      "score": { "path": "score", "label": "tUSD" }
    },
    "bets": [{ "id": "wins", "type": "win" }],
    "watchUrl": "https://tick-solana.vercel.app/byte/watch/{{tickRun}}"
  }
}
```
