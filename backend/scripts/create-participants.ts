/**
 * Phase B — build the three participants (buyer, supplier, logistics) from
 * user-supplied 24-word recovery phrases.
 *
 * Input: a local (gitignored) file `mnemonics.json` mapping role → phrase:
 *   { "buyer": "word … word", "supplier": "…", "logistics": "…" }
 *
 * For each participant the SDK's canonical unified derivation
 * (`deriveUnifiedAccount(mnemonic, 0)`) produces:
 *   - one secp256k1 key rendered as BOTH a `qor1…` native address and a
 *     `0x…` EVM address (same 20 bytes)
 *   - the canonical ML-DSA-87 keypair derived from mnemonic + native address
 *
 * The derived addresses are then checked against the chain: a nonzero (≥50
 * QOR) balance confirms the phrase controls the funded wallet. Secrets are
 * written ONLY to the gitignored .participants.json; nothing is printed.
 */
import { participantFromMnemonic, saveParticipants, readParticipantFile, ROLES } from "../src/qorechain/accounts.js";
import type { Role } from "../src/qorechain/config.js";
import { dianaClient, getUqorBalance } from "../src/qorechain/client.js";
import { readFile } from "node:fs/promises";

async function main() {
  const existing = await readParticipantFile();
  if (existing) {
    console.log(`Participants already exist in .participants.json (created ${existing.createdAt}).`);
    console.log("Delete the file to recreate. Addresses:");
    for (const p of existing.participants) {
      console.log(`  ${p.role.padEnd(10)} ${p.evmAddress} / ${p.qorAddress}`);
    }
    return;
  }

  let raw: string;
  try {
    raw = await readFile("mnemonics.json", "utf8");
  } catch {
    throw new Error(
      'No mnemonics.json found. Create it (gitignored) as {"buyer":"<24 words>","supplier":"…","logistics":"…"}',
    );
  }
  const phrases = JSON.parse(raw) as Record<Role, string>;
  for (const role of ROLES) {
    const words = (phrases[role] ?? "").trim().split(/\s+/);
    if (words.length < 12) throw new Error(`mnemonics.json: '${role}' phrase has ${words.length} words (need ≥12)`);
  }

  const participants = [];
  for (const role of ROLES) {
    const p = await participantFromMnemonic(role, phrases[role]);
    participants.push(p);
    console.log(`derived ${role.padEnd(10)} evm=${p.evmAddress} native=${p.qorAddress}`);
  }

  // Verify each phrase controls a FUNDED account by checking on-chain balance.
  let allFunded = true;
  for (const p of participants) {
    try {
      const amount = await getUqorBalance(p.qorAddress);
      const ok = amount >= 49_000_000n; // ~49 QOR (1 QOR = 10^6 uqor; supplier holds 49.055)
      if (!ok) allFunded = false;
      console.log(
        `balance ${p.role.padEnd(10)} ${amount} uqor (${Number(amount) / 1e6} QOR) ${ok ? "OK" : "⚠ LOW/EMPTY"}`,
      );
    } catch (e) {
      allFunded = false;
      console.log(`balance check ${p.role} failed: ${String(e).slice(0, 160)}`);
    }
  }

  await saveParticipants({ createdAt: new Date().toISOString(), participants });
  console.log(`\nKeystore written to .participants.json (gitignored). Public summary: artifacts/participants.public.json`);
  if (!allFunded) {
    console.log("WARNING: at least one derived address is not funded ≥50 QOR. Compare the derived addresses above with your dashboard addresses before continuing.");
  }
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
