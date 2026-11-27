// Temporary: finds which LiteSVM call crashes in CI.
import { writeSync } from "node:fs";
import { fileURLToPath } from "node:url";
const say = (s: string) => writeSync(1, `STEP ${s}\n`);
say("import web3"); const { Keypair, PublicKey } = await import("@solana/web3.js");
say("import litesvm"); const { LiteSVM } = await import("litesvm");
say("new"); const svm = new LiteSVM();
say("addProgram"); svm.addProgramFromFile(new PublicKey("5adXZ1k5eYzyzsnAEkHsEjTfQdg1QMv53H9Ltjj9vV2v"), fileURLToPath(new URL("./fixtures/tick.so", import.meta.url)));
say("getClock"); const clock = svm.getClock(); clock.unixTimestamp = 1_800_000_000n;
say("setClock"); svm.setClock(clock);
const k = Keypair.generate().publicKey;
say("setAccount"); svm.setAccount(k, { lamports: 10_000_000, data: new Uint8Array(82), owner: k, executable: false, rentEpoch: 0 });
say("airdrop"); svm.airdrop(k, 1_000_000_000n);
say("client import"); await import("../../app/lib/solana/program.ts");
say("done");
