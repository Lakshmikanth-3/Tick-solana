/**
 * Creates the devnet stake mint and its treasury, for a deployment that does not have the
 * original one's key.
 *
 * The program does not fix a mint: `market.mint` is set from the first stake and only has to stay
 * consistent within that market (`solana/programs/tick/src/lib.rs`), so any six-decimal SPL mint
 * works. What matters is that the server holds the mint authority, because /api/solana/fund mints
 * the opening gift.
 *
 *   npx tsx scripts/create-mint.ts
 *
 * It prints NEXT_PUBLIC_SOLANA_MINT and SOLANA_TREASURY_SK to put in .env.local and Vercel. The
 * treasury secret is printed once and never written to disk by this script.
 */
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { appendFileSync, readFileSync } from "node:fs";

/** tsx does not read .env.local the way Next does, so the treasury survives a rerun. */
function loadEnvLocal() {
  try {
    for (const line of readFileSync(".env.local", "utf8").split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("#") || !t.includes("=")) continue;
      const i = t.indexOf("=");
      const k = t.slice(0, i).trim();
      if (!process.env[k]) process.env[k] = t.slice(i + 1).trim();
    }
  } catch { /* no .env.local yet */ }
}
loadEnvLocal();

/**
 * The same treasury across runs. The faucet is rate-limited, so the first run usually ends asking
 * for SOL; generating a fresh keypair on the retry would strand whatever was just sent.
 */
function treasuryKey(): { key: Keypair; fresh: boolean } {
  const raw = process.env.SOLANA_TREASURY_SK?.trim();
  if (raw) {
    const bytes = raw.startsWith("[")
      ? Uint8Array.from(JSON.parse(raw))
      : Uint8Array.from(Buffer.from(raw, "base64"));
    return { key: Keypair.fromSecretKey(bytes), fresh: false };
  }
  const key = Keypair.generate();
  appendFileSync(".env.local", `\nSOLANA_TREASURY_SK=[${key.secretKey.toString()}]\n`, "utf8");
  return { key, fresh: true };
}

const RPC = process.env.NEXT_PUBLIC_SOLANA_RPC?.trim() || "https://api.devnet.solana.com";
const DECIMALS = 6;
/** Minted to the treasury up front so there is a visible supply before anyone signs in. */
const PREMINT = 1_000_000n * 10n ** BigInt(DECIMALS);

async function fund(connection: Connection, who: PublicKey) {
  const have = await connection.getBalance(who);
  if (have >= 0.5 * LAMPORTS_PER_SOL) return have;
  try {
    const sig = await connection.requestAirdrop(who, 2 * LAMPORTS_PER_SOL);
    await connection.confirmTransaction(sig, "confirmed");
  } catch {
    // The public faucet is routinely rate-limited; the caller is told where to go instead.
  }
  return connection.getBalance(who);
}

async function main() {
  const connection = new Connection(RPC, "confirmed");
  const { key: treasury, fresh } = treasuryKey();

  console.log("Treasury:", treasury.publicKey.toBase58(), fresh ? "(new, saved to .env.local)" : "(from .env.local)");
  console.log("Requesting devnet SOL…");
  const balance = await fund(connection, treasury.publicKey);
  console.log("Balance:", balance / LAMPORTS_PER_SOL, "SOL");

  if (balance < 0.1 * LAMPORTS_PER_SOL) {
    console.error(
      "\nNot enough devnet SOL — the airdrop was refused, which it usually is.\n\n" +
        "  Send 0.5 SOL to this address, then run this script again:\n" +
        "  " + treasury.publicKey.toBase58() + "\n\n" +
        "  https://faucet.solana.com  (paste the address, pick devnet)\n\n" +
        "The key is already in .env.local, so the address will be the same next run.",
    );
    process.exit(1);
  }

  console.log("Creating mint…");
  const mint = await createMint(connection, treasury, treasury.publicKey, null, DECIMALS);

  console.log("Pre-minting supply to the treasury…");
  const ata = await getOrCreateAssociatedTokenAccount(connection, treasury, mint, treasury.publicKey);
  await mintTo(connection, treasury, mint, ata.address, treasury, PREMINT);

  console.log("\n─────────────────────────────────────────────");
  console.log("Put these in app/.env.local AND in Vercel:\n");
  console.log("NEXT_PUBLIC_SOLANA_MINT=" + mint.toBase58());
  console.log("SOLANA_TREASURY_SK=[" + treasury.secretKey.toString() + "]");
  console.log("\nMint:     https://explorer.solana.com/address/" + mint.toBase58() + "?cluster=devnet");
  console.log("Treasury: https://explorer.solana.com/address/" + treasury.publicKey.toBase58() + "?cluster=devnet");
  console.log("─────────────────────────────────────────────");
}

main().catch((e) => {
  console.error("Failed:", e.message);
  process.exit(1);
});
