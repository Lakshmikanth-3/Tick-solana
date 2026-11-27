/**
 * Copies the Tick program's deployed bytecode from devnet into solana/tests/fixtures/tick.so.
 *
 * The program tests run against this file, so what they check is the binary actually deployed — not
 * a local build that might differ from it. The slot and the sha256 are written next to it, so anyone
 * can confirm the fixture matches the chain:
 *
 *   npx tsx scripts/dump-program.ts
 *
 * An upgradeable program's code lives in its ProgramData account, after a 45-byte header (a 4-byte
 * tag, the 8-byte deploy slot, and an optional 32-byte upgrade authority behind a 1-byte flag).
 */
import { Connection, PublicKey } from "@solana/web3.js";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const RPC = process.env.NEXT_PUBLIC_SOLANA_RPC?.trim() || "https://api.devnet.solana.com";
const PROGRAM = new PublicKey("5adXZ1k5eYzyzsnAEkHsEjTfQdg1QMv53H9Ltjj9vV2v");
const HEADER = 45;
const OUT = "../solana/tests/fixtures";

async function main() {
  const c = new Connection(RPC, "confirmed");
  const program = await c.getParsedAccountInfo(PROGRAM);
  const parsed = (program.value?.data as { parsed?: { info?: { programData?: string } } })?.parsed;
  const programData = parsed?.info?.programData;
  if (!programData) throw new Error("not an upgradeable program, or not found");

  const info = await c.getAccountInfo(new PublicKey(programData));
  if (!info) throw new Error("program data account not found");
  const view = new DataView(info.data.buffer, info.data.byteOffset, info.data.byteLength);
  const slot = view.getBigUint64(4, true);
  const authority = info.data[12] === 1 ? new PublicKey(info.data.subarray(13, 45)).toBase58() : null;
  const elf = info.data.subarray(HEADER);

  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/tick.so`, elf);
  const sha256 = createHash("sha256").update(elf).digest("hex");
  const meta = {
    program: PROGRAM.toBase58(),
    programData,
    cluster: "devnet",
    deploySlot: slot.toString(),
    upgradeAuthority: authority,
    bytes: elf.length,
    sha256,
    dumpedAt: new Date().toISOString(),
  };
  writeFileSync(`${OUT}/tick.so.json`, JSON.stringify(meta, null, 2) + "\n");
  console.log(JSON.stringify(meta, null, 2));
}

main().catch((e) => {
  console.error("FAIL:", e instanceof Error ? e.message : e);
  process.exit(1);
});
