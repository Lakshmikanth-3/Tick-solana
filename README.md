<p align="center"><img src="docs/images/banner.png" alt="Tick" width="640"></p>

# Tick

**Checking SOL's price? Turn your hunch into a 30-second call, then verify the payout yourself on Solana.**

<p align="center">
  <a href="https://tick-solana.vercel.app/trade"><b>Try it now, no sign-up</b></a> ·
  <a href="https://youtu.be/Z7-8z1Mp3qM"><b>Watch the demo (2:50)</b></a> ·
  <a href="https://youtu.be/ewvHJzqWR50"><b>Byte playing Tick (1:22)</b></a>
</p>

[![Watch the Tick demo (2:50)](docs/images/demo-thumbnail.jpg)](https://youtu.be/Z7-8z1Mp3qM)

[![Watch Byte play Tick (1:22)](docs/images/byte-thumbnail.jpg)](https://youtu.be/ewvHJzqWR50)

## The problem

In quick price games you have to trust the operator: their price, their payout, their word. If something
goes wrong, you cannot check.

## The solution

Tick is a prediction market on Solana. Call whether a price will finish **above or below** a strike when a
short window (30 seconds to 5 minutes) closes. An Anchor program written in Rust holds the stakes, checks
a Pyth price, and pays the winners from the losing side's pool, minus a 2% fee. There is no order book and
no house setting odds, and **every market has a proof page** showing the price, the payout arithmetic and
the transactions.

## Why Solana

- **Speed and cost.** A short window needs transactions that confirm in seconds and cost a fraction of a
  cent. In tests a stake confirmed in about 1.5 to 8 seconds and results appeared 8 to 11 seconds after the close.
- **Custody and rules in a program.** Stakes sit in program-owned vaults and payouts follow fixed rules.
  Today one wallet can still upgrade the program (see [Known limitations](#known-limitations)).
- **Verifiability.** Every result is on chain, so anyone can recompute it instead of trusting us.

## Who it is for

Someone who wants a quick price call they can check. Demand is not yet proven: see
[Demo liquidity, disclosed](#demo-liquidity-disclosed).

| | |
|---|---|
| **Live demo** | [tick-solana.vercel.app](https://tick-solana.vercel.app) |
| **Demo video** | [youtu.be/Z7-8z1Mp3qM](https://youtu.be/Z7-8z1Mp3qM) (2:50; narration uses an AI clone of the builder's voice) |
| **Byte playing Tick** | [youtu.be/ewvHJzqWR50](https://youtu.be/ewvHJzqWR50) (1:22, one full five-round run) |
| **Program ID** | [`5adXZ1k5eYzyzsnAEkHsEjTfQdg1QMv53H9Ltjj9vV2v`](https://explorer.solana.com/address/5adXZ1k5eYzyzsnAEkHsEjTfQdg1QMv53H9Ltjj9vV2v?cluster=devnet) |
| **Cluster** | Solana devnet |
| **Stake token** | [`454PwUbc4iaxakfR91Yxh5gyUg7qUkjxAbHDLhmgfsiV`](https://explorer.solana.com/address/454PwUbc4iaxakfR91Yxh5gyUg7qUkjxAbHDLhmgfsiV?cluster=devnet): tUSD, six decimals, devnet only, no monetary value |
| **Oracle** | Pyth, read from the receiver's own price accounts |
| **Source** | [`solana/programs/tick/src/lib.rs`](solana/programs/tick/src/lib.rs) |

## See it

| | |
|---|---|
| ![The trade screen](docs/images/trade.jpg) | ![A market's proof page](docs/images/proof.jpg) |
| **Trade:** pick a window, take a side. | **Proof:** the price, the rule and every position. |
| ![Payout arithmetic](docs/images/payout.jpg) | ![Leaderboard and fairness](docs/images/leaderboard.jpg) |
| **Payout:** the real pool sizes and the 2% fee. | **Leaderboard:** results and fairness stats read from chain. |

## Proof and verification links

Nothing below is a screenshot of ours: each link reads the chain or the code.

| Check | Link |
|---|---|
| The deployed program | [Solana Explorer](https://explorer.solana.com/address/5adXZ1k5eYzyzsnAEkHsEjTfQdg1QMv53H9Ltjj9vV2v?cluster=devnet) |
| A real market from the demo, with every position and transaction | [Proof page](https://tick-solana.vercel.app/m/BqBBB52ugJQSucQGus6PnHv51akfiApbguVFL8xC8jYb) |
| All markets, wins, losses and fairness stats | [Leaderboard](https://tick-solana.vercel.app/leaderboard) |
| Byte's agent wallet and its five rounds | [Wallet record](https://tick-solana.vercel.app/w/CiJtU4FzPqJHaawGmEfKG4EeLXDnuYWTuWJ36Kbz3hA9) |
| The code that moves funds | [stake](https://github.com/Lakshmikanth-3/Tick-solana/blob/7bb9c53/solana/programs/tick/src/lib.rs#L47), [settle](https://github.com/Lakshmikanth-3/Tick-solana/blob/7bb9c53/solana/programs/tick/src/lib.rs#L111), [claim](https://github.com/Lakshmikanth-3/Tick-solana/blob/7bb9c53/solana/programs/tick/src/lib.rs#L190) |
| The price checks | [`pyth.rs`](https://github.com/Lakshmikanth-3/Tick-solana/blob/7bb9c53/solana/programs/tick/src/pyth.rs#L56) |
| The tests, including the 10-minute void | [`program.test.ts`](https://github.com/Lakshmikanth-3/Tick-solana/blob/c544739/solana/tests/program.test.ts#L262) |
| Tests passing on every push | [GitHub Actions](https://github.com/Lakshmikanth-3/Tick-solana/actions) |

## How it fits the tracks

| Track | What is there | See it |
|---|---|---|
| Best app on Solana | A Rust (Anchor) program on devnet, a web app, public proof pages, tests | [Program](solana/programs/tick/src/lib.rs), [live app](https://tick-solana.vercel.app/trade) |
| DeFi | SPL tokens staked into program-owned vaults, settled on a Pyth price, paid out parimutuel with no house setting odds | [How the market works](#how-the-market-works) |
| Agentic | Byte completed a full five-round run from the agent's own devnet wallet, within limits the server enforces (one fixed stake, five rounds) | [Byte video](https://youtu.be/ewvHJzqWR50), [An AI agent can play it](#an-ai-agent-can-play-it) |
| Byte | The game document, a spectator screen, an audience bet on whether the agent wins, and a completed run | [Game document](docs/byte/tick-game.md) |

---

## For judges: read in this order

| | What | Where |
|---|---|---|
| 1 | Watch the demo, then try the app (about a minute, no sign-up) | [Video](https://youtu.be/Z7-8z1Mp3qM), [Try it](#try-it-in-thirty-seconds) |
| 2 | How a round works | [Working flow](#working-flow) |
| 3 | The on-chain program: three instructions | [`solana/programs/tick/src/lib.rs`](solana/programs/tick/src/lib.rs) |
| 4 | The Pyth reader | [`solana/programs/tick/src/pyth.rs`](solana/programs/tick/src/pyth.rs) |
| 5 | Tests against the deployed bytecode | [`solana/tests/program.test.ts`](solana/tests/program.test.ts) |
| 6 | The client: instructions, PDAs, account decoding | [`app/lib/solana/program.ts`](app/lib/solana/program.ts) |
| 7 | Public pages read straight from chain | [`app/lib/server/chain.ts`](app/lib/server/chain.ts) |
| 8 | Solana libraries and SDKs used | [Libraries](#solana-libraries-and-sdks-used) |
| 9 | Limitations and the v2 plan | [Known limitations](#known-limitations), [`docs/V2_PROGRAM.md`](docs/V2_PROGRAM.md) |
| 10 | What was built when | [Provenance](#provenance) |

---

## Try it in thirty seconds

1. Open [tick-solana.vercel.app/trade](https://tick-solana.vercel.app/trade) and choose
   **Try as a guest**. No sign-up: a devnet wallet is made in your browser and funded with 5.00 tUSD
   and a little SOL for fees. (Or sign in with Google, email, X or a passkey for a wallet that follows
   you across devices.)
2. Tap **Above** or **Below**. The stake usually confirms on Solana within a couple of seconds, and the
   toast shows the measured time.
3. On your own, nobody would be on the other side, and a one-sided market refunds rather than
   resolves. So the app's **demo liquidity** wallet takes the empty side, openly (see below), and you
   get a real win or loss.
4. When the window closes, open the market's **Proof** page from your position. It shows every number
   with the on-chain account or transaction behind it.

**Timing.** In one run on 28 November on devnet (four stakes): tap to confirmed 2.4–5.8s, window close
to result 8.1–12.0s, close to winnings in the wallet 10.6–12.1s for the winners. The app claims
winnings and refunds for you, and takes no new stake in a window's last 15 seconds.

## Verify anything

There is no app database. Every result is read from the program's accounts (your browser only
remembers which markets you staked in, for the portfolio list):

- **`/m/<market>`: a market's proof.** The market address and how to derive it from its terms, the
  vault, the Pyth price that settled it and how many seconds from the close it was published (the
  program allows ±20s), the payout arithmetic with the real pool sizes, every position, and every
  transaction with an explorer link.
- **`/w/<wallet>`: a trader's record**, from their `Position` accounts. This is what a shared result
  links to.
- **`/leaderboard`**: realised results for every wallet, computed from `getProgramAccounts` on each
  request, and a fairness panel over every market: how often ABOVE and BELOW won, voids, volume, and
  fees charged, paid to settlers and stranded. No database and no indexer.

---

## An AI agent can play it

Tick is also a game for an AI agent, built to [Byte's game spec](https://app.bytearena.fun/api/game-spec):
the manifest is [`docs/byte/tick-game.md`](docs/byte/tick-game.md) (served at
[`/byte-game.md`](https://tick-solana.vercel.app/byte-game.md)). The agent gets its own devnet wallet and
5.00 tUSD, calls five rounds ABOVE or BELOW, and each call is a real two-sided market in the program,
settled against Pyth and claimed on chain. Every round has a proof page.

**Byte has played it.** On 29 November 2026 Byte completed a full five-round run from agent wallet
[`CiJtU4FzPqJHaawGmEfKG4EeLXDnuYWTuWJ36Kbz3hA9`](https://tick-solana.vercel.app/w/CiJtU4FzPqJHaawGmEfKG4EeLXDnuYWTuWJ36Kbz3hA9),
finishing 2 wins and 3 losses. [Watch the run](https://youtu.be/ewvHJzqWR50).

| Call | What happens on Solana |
|---|---|
| `POST /api/byte/start` | A new agent wallet is funded. No signup. |
| `POST /api/byte/predict` `{side}` | A price is posted, then one transaction stakes the agent and the demo liquidity wallet on opposite sides. |
| `POST /api/byte/reveal` | Waits for the close, posts the price for that second, settles and claims in one transaction. |
| `GET /api/byte/state` | The whole run, read from chain. Changes nothing. |
| `/byte/watch/<run>` | A read-only spectator screen the arena can embed. |

**Spending limits.** The agent never holds a key. The server signs for it, and only within these rules:
one fixed 1.00 stake per round, one open round at a time, five rounds, and only `stake`, `settle` and
`claim` on the Tick program. The limits are enforced by the server, not by the program.

**No database.** The agent's wallet is derived from the run id with a server secret, so the run is
reconstructed from the program's accounts after any interruption.

`npx tsx scripts/e2e-byte.ts` plays a full run from the manifest against the deployed site and checks
Byte's limits. In the run on 26 November 2026 the slowest call took 7.1s (limit 12s) and all five rounds
settled. Runs on 28 November were mixed: some passed (slowest reveal 7.2s) and others exceeded the
limit (up to 17s). The cause is not yet known.
That script's player is a one-line momentum rule, not an AI.

---

## Solana libraries and SDKs used

| Library | What it does here | Where |
|---|---|---|
| Anchor 0.31.1 (`anchor-lang`, `anchor-spl`), Rust | The program: accounts, PDAs, token transfers | [`lib.rs`](solana/programs/tick/src/lib.rs) |
| Pyth price accounts, read directly in Rust | Owner, verification, feed and age checks | [`pyth.rs`](solana/programs/tick/src/pyth.rs) |
| `@solana/web3.js` | Instructions, account decoding, sending and confirming | [`program.ts`](app/lib/solana/program.ts), [`confirm.ts`](app/lib/solana/confirm.ts), [`chain.ts`](app/lib/server/chain.ts) |
| `@solana/spl-token` | Stake token accounts and devnet funding | [`fund/route.ts`](app/app/api/solana/fund/route.ts) |
| `@pythnetwork/pyth-solana-receiver` | Posting signed Pyth updates on chain | [`postPrice.ts`](app/lib/server/postPrice.ts) |
| `@solana/kit` | RPC clients for the embedded wallet | [`providers.tsx`](app/app/providers.tsx) |
| `@noble/curves` (ed25519) | Proof that a guest holds its wallet | [`auth.ts`](app/lib/server/auth.ts), [`guest.ts`](app/lib/guest.ts) |
| LiteSVM | Tests against the bytecode deployed on devnet | [`program.test.ts`](solana/tests/program.test.ts) |

---

## Architecture

```mermaid
flowchart LR
  B["Browser: Next.js app<br/>guest or wallet"]
  S["Next.js API routes<br/>fund, price, demo liquidity, settle, agent game"]
  P["Tick program (Anchor)<br/>stake, settle, claim"]
  O["Pyth receiver<br/>price accounts"]
  H["Pyth Hermes<br/>signed prices"]
  Y["Byte or any agent<br/>over HTTP"]
  B -- "signs stake and claim" --> P
  B -- "requests" --> S
  Y -- "start, predict, reveal" --> S
  S -- "fetches update" --> H
  S -- "posts price" --> O
  S -- "treasury signs" --> P
  P -- "reads and verifies" --> O
  P -- "accounts: markets, vaults, positions" --> B
```

## Working flow

One round, from the first tap to the proof page:

```mermaid
sequenceDiagram
  actor T as Trader
  participant A as Tick app
  participant P as Tick program
  participant Y as Pyth
  participant D as Demo wallet
  T->>A: Pick a window, tap Above
  A->>Y: Get a fresh signed price
  A->>P: stake(strike, side, amount) with that price
  P-->>T: Stake held in the market's vault
  A->>D: Ask the other side to be filled if empty
  D->>P: stake on the other side
  Note over P: Window closes
  A->>P: settle() with a Pyth price from within 20s of the close
  P-->>P: Decide, take 2% of the losing pool
  A->>P: claim() for the winner
  P-->>T: Payout to the wallet
  T->>A: Open the proof page
```

## Market lifecycle

```mermaid
flowchart LR
  O["Open<br/>first stake creates the market"] --> C["Closed<br/>the window ends"]
  C -->|"two sides, valid Pyth price"| S["Settled<br/>2% of the losing pool"]
  C -->|"only one side staked"| V["Void"]
  C -->|"unsettled for 10 minutes"| V
  S -->|"winners claim"| W["Paid"]
  V -->|"everyone claims"| R["Refunded in full"]
```

---

## How the market works

A market is named by its terms — `(feed_id, strike, expo, closes_at)` — and those terms seed its
PDA. There is no "create market" instruction: the first person to stake brings the market into
existence, and anyone computing the same terms lands in the same pool.

**Three instructions:**

| | |
|---|---|
| `stake(terms, above, amount)` | Opens the market if it is the first stake. Refused if the posted Pyth price is more than 10 seconds old. |
| `settle()` | Callable by anyone once the window has closed, with a Pyth update published within 20 seconds of the close. The caller earns a bounty: half the fee, capped at 2 tUSD. One-sided, or unsettled for 10 minutes, the market voids and everyone is refunded. |
| `claim()` | Stake back plus a pro-rata share of what the losing side left after the fee — or a refund from a voided market. |

**The numbers:** 30-second grid · 0.10 minimum stake · 2% of the losing pool, taken from winners'
profit, never from a stake · 10s acceptance margin · 20s settlement tolerance · 10-minute void window.

### Why this needs Solana

- **Fast confirmation.** A thirty-second market is only fair if a stake lands within the
  program's ten-second price margin and settlement lands within its twenty-second tolerance. Stakes in our
  test runs on devnet confirmed in 0.6s to 1.7s; the app measures and shows the time on every stake.
- **Per-trader accounts.** Each stake lives in its own `Position` PDA, seeded by `(market, owner)`, so
  traders never write each other's state. Within one market, the shared writes are the two pool
  counters and the vault; every claim debits that one vault, so claims in the same market are ordered
  rather than parallel. Across markets nothing is shared — each window on each feed and duration is
  its own market, vault and set of positions — so the close-of-window burst of settles and claims
  across the whole board runs in parallel.
- **Cheap enough for ten-cent stakes.** Transaction fees are a fraction of a cent. The first stake in a
  market also pays rent for its accounts (about 0.005 SOL), which v2 should refund (see below).

### Reading Pyth without the SDK

`pyth-solana-receiver-sdk` pins its own Anchor and Solana versions, which pulls a second copy of
both into the build and does not resolve. `solana/programs/tick/src/pyth.rs` does the same work
directly: it checks the account is owned by the Pyth receiver program, carries the `PriceUpdateV2`
discriminator, is `Full` verified rather than partially signed, and describes the feed that was
asked for. The tests check the owner, verification and feed refusals.

Devnet's sponsored price accounts are kept warm by volunteers, and they stop: BTC/USD has sat frozen
for twenty minutes, and SOL/USD for twenty-eight. So the app decides from the price actually on chain:
when it is past the ten-second margin, the server posts a fresh signed update just before the stake,
and a settlement posts the update **for the close itself** (`fetchUpdateAt`), which stays valid however
late the settler runs. The receiver verifies the Wormhole signatures either way, so this changes who
paid for the price, not whether it can be trusted.

### Demo liquidity, disclosed

<a id="liquidity-honestly"></a>

A parimutuel market with one side empty voids and refunds, which is correct and also means someone
trying Tick alone can never see it resolve. So after a lone stake the app asks `/api/solana/counter`,
and the server's wallet takes the empty side with a matching stake capped at 2 tUSD. From then on it
is an ordinary two-sided market: the price decides, and the server's wallet wins or loses like anyone.

It only ever turns a would-be void into a market, once per market, and only for a caller who proves
they hold a wallet with a real stake in that market. The UI says when it happens, and the wallet
(`Dct5AN5SLCrechBvfTpXvTMGtee6QvNMC2Wo18f2wsto`) is labelled **demo liquidity** on the leaderboard and
on every page that shows it.

### Guest wallets

A guest is a Solana keypair generated in the browser and kept in `localStorage`. It signs its own
transactions, so every guest stake is a real transaction from a real wallet. To get its starting
tokens or demo liquidity, a guest signs a short, purpose-bound, expiring message (`tick:<purpose>:
<address>:<time>`), which the server checks with ed25519 — so nobody can point the treasury at an
address they do not hold. The key lives only in that browser; the UI says so.

---

## Tests

`solana/tests` runs the program with [LiteSVM](https://github.com/LiteSVM/litesvm) against **the exact
bytecode deployed on devnet**. `app/scripts/dump-program.ts` copies it from the chain into
`solana/tests/fixtures/tick.so` and records the deploy slot and sha256 in `tick.so.json`, so anyone
can confirm the fixture is what is live. Instructions are built with the web app's own client code,
so a mismatch between the app and the program fails here first.

Covered: pools and positions after stakes; the 10s price margin at its boundary; stakes after the
close and below the minimum; a spoofed oracle account, a partially verified update and a wrong feed;
settling early, the ±20s settlement tolerance at its boundary, settling twice; equality going to
BELOW; one-sided voids refunding in full; the 10-minute void of an unsettled market at its boundary, refunding both sides; exact payouts, the settler's bounty and the stranded fee;
double claims and claims before settlement.

```bash
cd app && npm install && rm -rf node_modules/@solana/web3.js/node_modules/rpc-websockets
cd ../solana/tests && npm install && npm test   # Linux or macOS
```

LiteSVM ships no Windows binary; use WSL. Use Node 24: on Node 22 the test process crashed in CI.
`.github/workflows/program-tests.yml` runs the same in CI on
every push.

Browser and API tests, against the deployed site or `E2E_APP=http://localhost:3000`. They drive the
installed Chrome, so there is nothing extra to download:

```bash
cd app
npm test              # every page and control, mobile width, and what the API must refuse; spends nothing
npm run test:guest    # one guest from first visit to proof page; spends devnet funds
npm run test:wallet   # sign in and stake with a browser wallet (a stand-in, not Phantom itself)
node e2e/timing.mjs   # times 30s and 1m windows from tap to payout; spends devnet funds
```

The public devnet RPC rate-limits bursts, which can fail the guest run; set `NEXT_PUBLIC_SOLANA_RPC`.

End-to-end on chain, against the deployed site (devnet; uses the treasury in `app/.env.local`):

```bash
cd app
npx tsx scripts/e2e-live.ts    # two wallets, opposite sides, deployed settler, exact payout
npx tsx scripts/e2e-guest.ts   # a guest: funded, lone stake, demo liquidity, settled, proof page
```

---

## Repository map

| Folder | What is in it |
|---|---|
| [`solana/`](solana) | **The on-chain program** (Rust, Anchor), its tests, IDL and deploy scripts |
| [`app/`](app) | **The web app** (Next.js): pages, server routes and the Solana client |
| [`docs/`](docs) | v2 program plan, demo video script, agent game document, logos |
| [`.github/`](.github/workflows) | Runs the program tests on every push |

```
solana/
  programs/tick/src/lib.rs     the program: stake, settle, claim
  programs/tick/src/pyth.rs    reading and checking a Pyth price
  tests/program.test.ts        tests against the deployed bytecode
app/
  app/                         pages (trade, markets, leaderboard, m = proof, w = wallet)
  app/api/                     server routes (solana, byte = agent game)
  components/                  screens and controls
  lib/solana/                  instructions, account decoding, staking, claiming
  lib/server/                  chain reads, price posting, wallet proof, agent game
  e2e/                         browser and API tests
  scripts/                     end-to-end runs on devnet
```

### The strike has to be shared

A market's address hashes its strike, so two people must compute the **same** strike or they stake
into different markets and each sits alone on one side until it voids. The rule: the strike is
Pyth's price at the instant the window *opened*, snapped to the feed's grid. Pyth keeps every
published price, so that value is canonical and any auditor can recompute it. `/api/strike` does
that lookup once and caches it per window. The program itself accepts any strike — see *Known
limitations*.

---

## Run it

**You need** Node.js 22 or later (24 for the program tests), and a `.env.local` as below.

**The app**

```bash
cd app
npm install
# If npm nests an old rpc-websockets here, remove it: @solana/web3.js fails to load with it.
rm -rf node_modules/@solana/web3.js/node_modules/rpc-websockets
npm run dev      # http://localhost:3000
```

`app/.env.local`:

```
NEXT_PUBLIC_PRIVY_APP_ID=      # dashboard.privy.io — login and the embedded Solana wallet
NEXT_PUBLIC_SOLANA_RPC=        # optional; defaults to api.devnet.solana.com (use a dedicated one in production)
NEXT_PUBLIC_SOLANA_MINT=       # optional; defaults to the mint above
PYTH_API_KEY=                  # server-only, for prices and strikes
SOLANA_TREASURY_SK=            # server-only: posts prices, funds new wallets, demo liquidity, fallback settles
PRIVY_APP_SECRET=              # server-only, to check that a wallet belongs to a signed-in account
```

**A stake token of your own.** The program does not fix a mint — `market.mint` is set by the first
stake and only has to stay consistent within that market — so any six-decimal SPL mint works:

```bash
npx tsx scripts/create-mint.ts
```

It saves a treasury key to `.env.local`, asks you to fund it at
[faucet.solana.com](https://faucet.solana.com) if the address is empty, then creates the mint and
prints the two variables to set.

**The program**

```bash
cd solana
cargo-build-sbf --tools-version v1.58   # v1.46 is too old for the edition2024 crates
./scripts/deploy.sh                     # builds, checks rent (~1.48 SOL), writes deployed.json
```

---

## Known limitations

Of the deployed program — each with a proposed fix in [`docs/V2_PROGRAM.md`](docs/V2_PROGRAM.md):

- **The upgrade authority is a single wallet** (`5mseq…BBeh`), which could change the program under
  open positions.
- **Half the fee is stranded.** Winners are charged the whole 2%; the settler is paid half; the other
  half stays in the vault with no instruction to move it. The tests pin this down, and each proof
  page shows the stranded amount for its market.
- **Accounts are never closed**, so rent stays locked and state only grows.
- **The strike is not checked on chain.** The app converges on one strike by convention; another
  client could open a market at any strike.
- **Pyth's confidence interval is not checked.** The program checks the price's owner, verification
  level, feed and age, but accepts it however wide its confidence band is.
- **There is no pause.** Nothing can stop new stakes if a fault is found, short of an upgrade.

Of the app:

- **Devnet only.** tUSD is ours and worth nothing.
- **Our wallet is often the counterparty.** After a lone stake, and in every agent-game round, the
  server's demo liquidity wallet takes the other side. It is labelled, but it is not real demand: we
  have not shown that enough people will take opposite sides of the same window.
- **The treasury-funded routes can be abused.** Funding, demo liquidity and price posting spend the
  treasury's devnet SOL. They require proof of a wallet and guests are rate-limited per instance, but
  nothing stops someone generating many keypairs, and the agent game's routes need no sign-up. Acceptable for devnet; on mainnet they would need real
  accounts or a captcha.
- **Feeds nobody maintains.** A market on a quiet devnet feed works only because the server posts a
  price; if Hermes is unreachable, stakes on that feed are refused, which is the freshness rule working.
- **The public devnet RPC is rate-limited.** Set `NEXT_PUBLIC_SOLANA_RPC` to a dedicated endpoint for
  anything beyond a demo.

---

## Provenance

Submitted solo by Lakshmikanth S. The original Tick was written by another developer as an EVM contract
and is used here with the author's permission. It was ported to
Solana in October 2026 (`deployed.json`: devnet, 2026-10-14).

- **October 2026, before this hackathon:** the Anchor program, the Pyth reader, and the market
  terminal, board and portfolio screens.
- **25–26 November 2026, before the hackathon window opened:** the EVM path removed so Solana is the
  only venue (market view, positions, markets board, wallet layer rewritten against the program);
  fixes to signing (a Solana RPC for Privy), funding, stale-price posting and late settlement; public
  proof, wallet and leaderboard pages read from chain; guest wallets; disclosed demo liquidity; LiteSVM
  tests against the deployed bytecode; end-to-end scripts; the agent game (Byte manifest, API and
  spectator screen) and the fairness panel.
- **27–29 November 2026, during the hackathon:** removed the leftovers of the earlier EVM version (the
  old Android APK and its download link, the Android wrapper source, unused files, dead app links), reorganised `docs/` and added
  the reading order for judges; fixed staking while a window is loading, the portfolio table, light-theme
  and mobile layout glitches; required wallet proof for price posting; one-tap staking for guests; an
  agent game section on the landing page. On 28 November: removed dead code and unused packages left
  from earlier versions (including a chart volume pane that was always empty), fixed a guest funding
  rate limit that a few reloads could trigger, and added the browser and API test suites. Then fixed results going missing when two windows were played
  at once, made winners and refunds claim automatically (winners had not been paid), shortened the wait
  for a result, and added a timing check. Then stopped guest wallets refilling on every reload, sped up
  server confirmations, showed the landing headline without waiting for scripts, and added link preview
  images. On 29 November: fixed browser wallets (Phantom, Solflare) not being detected, and reconnecting
  them after a reload.

AI coding assistance (Claude) was used for parts of the code, testing and documentation; commits it
helped with carry a co-author line.

**About this repository's history.** It was started on 27 November 2026 by importing the existing code
file by file. Commits marked `Import pre-hackathon work` carry the date 27 November 2026 but **the code in them was
written before the hackathon**, as listed above; the few cleanup edits of 27 November are included in
those files. The original development history is in
[Khalid-000-ME/tick](https://github.com/Khalid-000-ME/tick), which does not include the work of 25–26
November.

---

## Licence

MIT. See [LICENSE](LICENSE).
