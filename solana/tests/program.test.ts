import { writeSync as __w } from "node:fs";
/**
 * Tests for the Tick program, run against the EXACT bytecode deployed on devnet.
 *
 * `fixtures/tick.so` is copied from the chain by `app/scripts/dump-program.ts`, and its slot and
 * sha256 are recorded in `fixtures/tick.so.json`, so these tests say something about the program
 * people actually use rather than a local build that might differ from it.
 *
 * Instructions are built with the same functions the web app uses (`app/lib/solana/program.ts`), so a
 * mismatch between the client and the program fails here, not in front of a user.
 *
 * Run (Linux or macOS; LiteSVM ships no Windows binary):
 *   cd app && npm ci && cd ../solana/tests && npm ci && npm test
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { LiteSVM, FailedTransactionMetadata, type TransactionMetadata } from "litesvm";
import { createRequire } from "node:module";
import type * as Web3 from "@solana/web3.js";

// Loaded through require so this file gets the same copy of web3.js as LiteSVM, which is CommonJS.
// With an ESM import its `instanceof Transaction` check fails, it reads a legacy transaction as a
// versioned one, and the native code crashes with std::bad_alloc.
const { Keypair, PublicKey, Transaction, TransactionInstruction, SystemProgram } =
  createRequire(import.meta.url)("@solana/web3.js") as typeof Web3;
type Keypair = Web3.Keypair;
type PublicKey = Web3.PublicKey;
type TransactionInstruction = Web3.TransactionInstruction;

__w(2,"STEP imports ok\n");
const PROGRAM_ID = new PublicKey("5adXZ1k5eYzyzsnAEkHsEjTfQdg1QMv53H9Ltjj9vV2v");
const PYTH_RECEIVER = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const FIXTURE = fileURLToPath(new URL("./fixtures/tick.so", import.meta.url));

const SOL_FEED = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
const BTC_FEED = "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
const EXPO = -8;
const STRIKE = 7_000_000_000n; // $70.00
const NOW = 1_800_000_000;
const CLOSE = NOW + 30;

// The client reads its stake mint from the environment when it is imported, so the mint is chosen
// before the import.
const mintAuthority = Keypair.generate();
const MINT = Keypair.generate().publicKey;
process.env.NEXT_PUBLIC_SOLANA_MINT = MINT.toBase58();
__w(2,"STEP before client\n");
const P = await import("../../app/lib/solana/program.ts");
__w(2,"STEP client ok\n");

/* ------------------------------------------------------------------ byte packing */

const u64 = (n: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b; };
const i64 = (n: bigint) => { const b = Buffer.alloc(8); b.writeBigInt64LE(n); return b; };
const i32 = (n: number) => { const b = Buffer.alloc(4); b.writeInt32LE(n); return b; };
/** One copy of web3.js throughout, whatever copy the client's builders came from. */
const pk = (k: { toBase58(): string }) => new PublicKey(k.toBase58());

/** SPL Mint, 82 bytes: authority, supply, decimals, initialised, no freeze authority. */
const mintData = () => Buffer.concat([
  Buffer.from([1, 0, 0, 0]), mintAuthority.publicKey.toBuffer(), u64(1_000_000_000_000n),
  Buffer.from([6, 1]), Buffer.alloc(36),
]);

/** SPL token account, 165 bytes, initialised, no delegate, not native, no close authority. */
const tokenData = (owner: PublicKey, amount: bigint) => Buffer.concat([
  MINT.toBuffer(), owner.toBuffer(), u64(amount), Buffer.alloc(36), Buffer.from([1]), Buffer.alloc(12), u64(0n), Buffer.alloc(36),
]);

/** A Pyth `PriceUpdateV2`, as the receiver program writes it. See solana/programs/tick/src/pyth.rs. */
const priceData = (o: { feed?: string; price: bigint; publishTime: number; full?: boolean }) => Buffer.concat([
  Buffer.from([34, 241, 35, 99, 157, 126, 244, 205]), // discriminator
  Buffer.alloc(32), // write authority
  o.full === false ? Buffer.from([0, 5]) : Buffer.from([1]), // Partial { num_signatures: 5 } | Full
  Buffer.from(o.feed ?? SOL_FEED, "hex"),
  i64(o.price), u64(1_000n), i32(EXPO), i64(BigInt(o.publishTime)), i64(BigInt(o.publishTime - 1)),
  i64(o.price), u64(1_000n),
  u64(1n), // posted slot
]);

const account = (data: Uint8Array, owner: PublicKey) =>
  ({ lamports: 10_000_000, data, owner, executable: false, rentEpoch: 0 });

/* ------------------------------------------------------------------ a fresh world per test */

const terms = (o: Partial<{ strike: bigint; closesAt: number }> = {}) => ({
  feedId: P.hexBytes(SOL_FEED), strike: o.strike ?? STRIKE, expo: EXPO, closesAt: BigInt(o.closesAt ?? CLOSE),
});

function world() {
  __w(2,"STEP world\n"); const svm = new LiteSVM(); __w(2,"STEP new ok\n");
  svm.addProgramFromFile(PROGRAM_ID, FIXTURE);
  __w(2,"STEP program ok\n"); setTime(svm, NOW); __w(2,"STEP time ok\n");
  svm.setAccount(MINT, account(mintData(), TOKEN_PROGRAM));
  const people = { alice: Keypair.generate(), bob: Keypair.generate(), carol: Keypair.generate(), settler: Keypair.generate() };
  for (const k of Object.values(people)) {
    svm.airdrop(k.publicKey, 10_000_000_000n);
    svm.setAccount(pk(P.tokenAccount(k.publicKey)), account(tokenData(k.publicKey, 100_000_000n), TOKEN_PROGRAM));
  }
  __w(2,"STEP accounts ok\n"); return { svm, ...people };
}

function setTime(svm: LiteSVM, unix: number) {
  const clock = svm.getClock();
  clock.unixTimestamp = BigInt(unix);
  svm.setClock(clock);
}

/** Writes a price into the sponsored feed account, the one the client passes by default. */
function setPrice(svm: LiteSVM, o: Parameters<typeof priceData>[0], at?: PublicKey, owner = PYTH_RECEIVER) {
  const address = at ?? pk(P.priceAccount(P.hexBytes(o.feed ?? SOL_FEED)));
  svm.setAccount(address, account(priceData(o), owner));
  return address;
}

/** Rebuilds an instruction with this file's web3.js, whichever copy the client used. */
const local = (ix: { programId: { toBase58(): string }; keys: { pubkey: { toBase58(): string }; isSigner: boolean; isWritable: boolean }[]; data: Uint8Array }) =>
  new TransactionInstruction({
    programId: pk(ix.programId),
    keys: ix.keys.map((k) => ({ pubkey: pk(k.pubkey), isSigner: k.isSigner, isWritable: k.isWritable })),
    data: Buffer.from(ix.data),
  });

function send(svm: LiteSVM, signer: Keypair, ...ixs: Parameters<typeof local>[0][]) {
  const tx = new Transaction();
  __w(2,"STEP send\n"); tx.recentBlockhash = svm.latestBlockhash(); __w(2,"STEP blockhash "+tx.recentBlockhash+"\n");
  tx.feePayer = signer.publicKey;
  tx.add(...ixs.map(local));
  tx.sign(signer); __w(2,"STEP signed "+tx.serialize().length+" legacy "+(tx instanceof Transaction)+"\n");
  const result = svm.sendTransaction(tx); __w(2,"STEP sent\n");
  svm.expireBlockhash(); // an identical transaction later must not be rejected as a duplicate
  return result;
}

/** The program's own error name, from Anchor's log line, or null if the transaction succeeded. */
function errorOf(result: TransactionMetadata | FailedTransactionMetadata): string | null {
  if (!(result instanceof FailedTransactionMetadata)) return null;
  const logs = result.meta().logs().join("\n");
  return logs.match(/Error Code: (\w+)/)?.[1] ?? `failed: ${logs.split("\n").slice(-3).join(" | ")}`;
}

const ok = (result: TransactionMetadata | FailedTransactionMetadata) => assert.equal(errorOf(result), null);

const stake = (svm: LiteSVM, who: Keypair, above: boolean, amount: bigint, t = terms(), price?: PublicKey) =>
  send(svm, who, P.stakeIx(who.publicKey, t, above, amount, price));
const settle = (svm: LiteSVM, who: Keypair, t = terms(), price?: PublicKey) =>
  send(svm, who, P.settleIx(who.publicKey, t, price));
const claim = (svm: LiteSVM, who: Keypair, t = terms()) => send(svm, who, P.claimIx(who.publicKey, t));

const tokens = (svm: LiteSVM, owner: PublicKey) =>
  Buffer.from(svm.getAccount(pk(P.tokenAccount(owner)))!.data).readBigUInt64LE(64);
const vaultTokens = (svm: LiteSVM, t = terms()) =>
  Buffer.from(svm.getAccount(pk(P.vaultPda(P.marketPda(t))))!.data).readBigUInt64LE(64);
const market = (svm: LiteSVM, t = terms()) => P.decodeMarket(svm.getAccount(pk(P.marketPda(t)))!.data);

/* ------------------------------------------------------------------ the tests */

describe("stake", () => {
  it("fills the pools, records each trader's own position, and moves the tokens into the vault", () => {
    const { svm, alice, bob } = world();
    setPrice(svm, { price: STRIKE, publishTime: NOW });
    ok(stake(svm, alice, true, 1_000_000n));
    ok(stake(svm, bob, false, 2_000_000n));

    const m = market(svm);
    assert.equal(m.poolAbove, 1_000_000n);
    assert.equal(m.poolBelow, 2_000_000n);
    assert.equal(vaultTokens(svm), 3_000_000n);
    assert.equal(tokens(svm, alice.publicKey), 99_000_000n);
    const pos = P.decodePosition(svm.getAccount(pk(P.positionPda(P.marketPda(terms()), alice.publicKey)))!.data);
    assert.deepEqual([pos.above, pos.below, pos.claimed], [1_000_000n, 0n, false]);
  });

  it("accepts a price exactly 10s old and refuses one 11s old (PriceStale)", () => {
    const { svm, alice, bob } = world();
    setPrice(svm, { price: STRIKE, publishTime: NOW - 10 });
    ok(stake(svm, alice, true, 1_000_000n));
    setPrice(svm, { price: STRIKE, publishTime: NOW - 11 });
    assert.equal(errorOf(stake(svm, bob, false, 1_000_000n)), "PriceStale");
  });

  it("refuses a stake once the window has closed (WindowClosed)", () => {
    const { svm, alice } = world();
    setTime(svm, CLOSE);
    setPrice(svm, { price: STRIKE, publishTime: CLOSE });
    assert.equal(errorOf(stake(svm, alice, true, 1_000_000n)), "WindowClosed");
  });

  it("refuses a stake below the 0.10 minimum (StakeTooSmall)", () => {
    const { svm, alice } = world();
    setPrice(svm, { price: STRIKE, publishTime: NOW });
    assert.equal(errorOf(stake(svm, alice, true, 99_999n)), "StakeTooSmall");
  });
});

describe("the oracle", () => {
  it("refuses a price account not owned by the Pyth receiver, even with valid-looking bytes (WrongPriceOwner)", () => {
    const { svm, alice } = world();
    const forged = setPrice(svm, { price: STRIKE, publishTime: NOW }, Keypair.generate().publicKey, SystemProgram.programId);
    assert.equal(errorOf(stake(svm, alice, true, 1_000_000n, terms(), forged)), "WrongPriceOwner");
  });

  it("refuses a partially verified update (PriceNotVerified)", () => {
    const { svm, alice } = world();
    setPrice(svm, { price: STRIKE, publishTime: NOW, full: false });
    assert.equal(errorOf(stake(svm, alice, true, 1_000_000n)), "PriceNotVerified");
  });

  it("refuses an update for a different feed (WrongFeed)", () => {
    const { svm, alice } = world();
    // A BTC price written where the SOL price is expected.
    const at = pk(P.priceAccount(P.hexBytes(SOL_FEED)));
    setPrice(svm, { feed: BTC_FEED, price: STRIKE, publishTime: NOW }, at);
    assert.equal(errorOf(stake(svm, alice, true, 1_000_000n)), "WrongFeed");
  });
});

describe("settle", () => {
  function twoSided() {
    const w = world();
    setPrice(w.svm, { price: STRIKE, publishTime: NOW });
    ok(stake(w.svm, w.alice, true, 1_000_000n));
    ok(stake(w.svm, w.bob, false, 2_000_000n));
    return w;
  }

  it("refuses to settle before the close (WindowOpen)", () => {
    const { svm, settler } = twoSided();
    setTime(svm, CLOSE - 1);
    assert.equal(errorOf(settle(svm, settler)), "WindowOpen");
  });

  it("accepts a price published exactly 20s after the close and refuses 21s (PriceOutOfWindow)", () => {
    const { svm, settler } = twoSided();
    setTime(svm, CLOSE + 25);
    setPrice(svm, { price: STRIKE + 1n, publishTime: CLOSE + 21 });
    assert.equal(errorOf(settle(svm, settler)), "PriceOutOfWindow");
    setPrice(svm, { price: STRIKE + 1n, publishTime: CLOSE + 20 });
    ok(settle(svm, settler));
    assert.equal(market(svm).settled, true);
  });

  it("refuses to settle twice (AlreadySettled)", () => {
    const { svm, settler, carol } = twoSided();
    setTime(svm, CLOSE + 1);
    setPrice(svm, { price: STRIKE + 1n, publishTime: CLOSE });
    ok(settle(svm, settler));
    assert.equal(errorOf(settle(svm, carol)), "AlreadySettled");
  });

  it("gives a price equal to the strike to BELOW: ABOVE needs strictly greater", () => {
    const { svm, settler } = twoSided();
    setTime(svm, CLOSE + 1);
    setPrice(svm, { price: STRIKE, publishTime: CLOSE });
    ok(settle(svm, settler));
    const m = market(svm);
    assert.equal(m.aboveWon, false);
    assert.equal(m.void, false);
  });

  it("voids a one-sided market without reading a price, and refunds the stake in full", () => {
    const { svm, alice, settler } = world();
    setPrice(svm, { price: STRIKE, publishTime: NOW });
    ok(stake(svm, alice, true, 1_000_000n));
    setTime(svm, CLOSE + 1);
    // A stale price that could never settle a two-sided market: a void never reads it.
    setPrice(svm, { price: STRIKE, publishTime: NOW - 1_000 });
    ok(settle(svm, settler));
    assert.equal(market(svm).void, true);
    ok(claim(svm, alice));
    assert.equal(tokens(svm, alice.publicKey), 100_000_000n);
  });
});

describe("claim", () => {
  it("pays each winner stake + (losing − fee) pro rata, pays the settler half the fee, and strands the other half", () => {
    const { svm, alice, bob, carol, settler } = world();
    setPrice(svm, { price: STRIKE, publishTime: NOW });
    ok(stake(svm, alice, true, 1_000_000n));
    ok(stake(svm, carol, true, 3_000_000n));
    ok(stake(svm, bob, false, 2_000_000n));

    setTime(svm, CLOSE + 1);
    setPrice(svm, { price: STRIKE + 1n, publishTime: CLOSE });
    const before = tokens(svm, settler.publicKey);
    ok(settle(svm, settler));

    // fee = 2% of the losing pool = 40_000; bounty = min(fee / 2, 2.00) = 20_000
    assert.equal(market(svm).fee, 40_000n);
    assert.equal(tokens(svm, settler.publicKey) - before, 20_000n);

    ok(claim(svm, alice));
    ok(claim(svm, carol));
    ok(claim(svm, bob));
    // alice: 1.00 + (2.00 − 0.04) × 1/4 = 1.49    carol: 3.00 + 1.96 × 3/4 = 4.47    bob: lost
    assert.equal(tokens(svm, alice.publicKey), 100_000_000n - 1_000_000n + 1_490_000n);
    assert.equal(tokens(svm, carol.publicKey), 100_000_000n - 3_000_000n + 4_470_000n);
    assert.equal(tokens(svm, bob.publicKey), 100_000_000n - 2_000_000n);

    // Known limitation, pinned here so a v2 that fixes it has to change this line on purpose:
    // fee − bounty stays in the vault, and no instruction can move it.
    assert.equal(vaultTokens(svm), 40_000n - 20_000n);
  });

  it("refuses a second claim (AlreadyClaimed)", () => {
    const { svm, alice, bob, settler } = world();
    setPrice(svm, { price: STRIKE, publishTime: NOW });
    ok(stake(svm, alice, true, 1_000_000n));
    ok(stake(svm, bob, false, 1_000_000n));
    setTime(svm, CLOSE + 1);
    setPrice(svm, { price: STRIKE + 1n, publishTime: CLOSE });
    ok(settle(svm, settler));
    ok(claim(svm, alice));
    assert.equal(errorOf(claim(svm, alice)), "AlreadyClaimed");
  });

  it("refuses to pay out before settlement (NotSettled)", () => {
    const { svm, alice } = world();
    setPrice(svm, { price: STRIKE, publishTime: NOW });
    ok(stake(svm, alice, true, 1_000_000n));
    assert.equal(errorOf(claim(svm, alice)), "NotSettled");
  });
});
