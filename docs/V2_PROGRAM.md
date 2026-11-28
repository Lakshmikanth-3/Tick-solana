# Program v2: what to change, and why

The deployed program (`5adXZ1k5eYzyzsnAEkHsEjTfQdg1QMv53H9Ltjj9vV2v`) works, and the tests in
`solana/tests` pin down how it behaves today. These are the changes worth making in a v2, each found
by reading the deployed code or by watching it run on devnet. None of them is a bug that loses a
trader's money; they are the things a careful reviewer will ask about.

Deploy v2 under the team's own keys. That also settles the first item, and gives the Rust work a clean
timeline. After deploying, update `SOLANA.programId` in `app/lib/solana/program.ts`, `PROGRAM_ID` in
`solana/tests/program.test.ts` and `app/scripts/dump-program.ts`, then re-run the dump so the tests
cover the new binary.

## 1. Upgrade authority is a single wallet

`5mseqiAVTHpczr4PCSFVU16GBP7wKwn4Fnp7tUVQBBeh` can replace the program at any time. That contradicts
"no house": whoever holds that key could change the rules under open positions.

**Fix:** move the authority to a Squads multisig (`solana program set-upgrade-authority`), or make the
program immutable (`--final`) once it is audited. Either way, say which in the README.

## 2. Half the fee is stranded in the vault

`settle` computes `fee = losing * 2%` and pays the settler `bounty = min(fee / 2, 2.00)`. `claim` pays
winners `stake + (losing - fee) * stake / winning`, so winners are charged the whole fee. The difference,
`fee - bounty`, stays in the vault, and no instruction can move it. The test
`pays each winner … strands the other half` asserts exactly this, so fixing it means changing that
line on purpose.

**Fix, simplest:** pay the whole fee to the settler (`bounty = min(fee, MAX_BOUNTY)`) and charge
winners only what was paid out, i.e. `profit = (losing - bounty) * stake / winning`. Nothing strands.

**Fix, if there should be protocol revenue:** add a `fee_vault` token account owned by a config PDA and
transfer `fee - bounty` into it during `settle`, with a `withdraw_fees` instruction gated on a stored
admin (the same multisig as above).

## 3. Accounts are never closed

Market, vault and position accounts live forever, so their rent (about 0.005 SOL per market) is locked
and the program's state only grows.

**Fix:** add `close = owner` to `position` in the `Claim` accounts. For markets, count open positions
(`market.open_positions`, incremented on a position's first stake, decremented on claim) and add a
permissionless `close_market` that closes the vault and market once the count is zero, refunding rent
to whoever opened the market.

## 4. The strike is not checked on chain

The first staker names the market, strike included, and the program accepts any strike. The app
converges everyone on one strike by convention (Pyth's price at the window's opening instant, from
`/api/strike`), but a different client can open a market at any strike and split the liquidity.

**Fix:** on the first stake, require the strike to sit within a small band of the oracle price being
read (for example `|strike - price| <= price / 1000`), or snap it to a grid stored per feed.

## 5. Overflow panics instead of failing cleanly

`checked_add(amount).unwrap()` and `checked_mul(..).unwrap()` abort the transaction with a panic on
overflow. The outcome is the same (nothing changes), but the error is unreadable.

**Fix:** `.ok_or(TickError::Overflow)?` with a new `Overflow` error variant.

## 6. Publish the IDL on chain

`anchor idl init --filepath solana/idl/tick.json 5adX…` lets explorers decode Tick instructions instead
of showing raw bytes, which makes every transaction link the app shows readable.

## 7. Verified build

`solana-verify` (OtterSec) builds the program in a pinned Docker image and records that the on-chain
bytes match a given commit. Explorers then show "verified", which is the strongest cheap trust signal
there is.

## 8. Check Pyth's confidence interval

The program reads `conf` but never uses it, so a price with a very wide band can decide a market.

**Fix:** refuse a stake or a settlement when `conf` exceeds a set fraction of the price.

## 9. An emergency pause

A timelock on upgrades protects users and also slows the response to a live fault.

**Fix:** a narrowly scoped pause that stops new stakes only. It must not move funds or block `settle` or
`claim`.

## 10. Who holds the upgrade keys

**Fix:** move the authority to a multisig with a delay, with named holders, hardware wallets and a
recovery plan. The current holder can transfer it without any change to the program.
