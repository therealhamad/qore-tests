/**
 * Rotate a participant's ML-DSA-87 key via MsgRotatePQCKey — WITH WRITE-AHEAD
 * SECRET PERSISTENCE.
 *
 * Incident this script is written to prevent (see docs/BLOCKERS.md B-1): an
 * earlier rotation broadcast the tx, then crashed before the NEW secret was
 * saved. The on-chain key was replaced by a key whose secret existed only in
 * process memory and was lost — permanently bricking the account's native
 * lane (hybrid verification against the registered key fails forever).
 *
 * Safe order of operations implemented here:
 *   0. Refuse to run without explicit operator intent (--confirm).
 *   1. Generate the new keypair.
 *   2. PERSIST the pending rotation (old key, new key, both secrets, tx
 *      status) to a gitignored file with mode 0600 BEFORE broadcasting.
 *      NOTE: like the rest of this POC's keystore this is plaintext-on-disk;
 *      production must use the OS keychain or an established encrypted
 *      keystore. No custom cryptography is invented here.
 *   3. Broadcast the rotation (hybrid-signed with the CURRENT key).
 *   4. Wait for inclusion, re-read pqcKeyStatus, and require:
 *      registered ∧ keyMatches(new) ∧ algorithmId==1 ∧ possessionProven.
 *   5. Only after verification, atomically promote the new key into the
 *      keystore and remove the pending file.
 *   6. On any failure the pending file is KEPT (never auto-deleted) with
 *      printed recovery instructions; the old keystore entry is untouched.
 *
 * Usage: npx tsx scripts/rotate-pq-keys.ts --confirm [role ...]
 * Writes artifacts/pq-key-rotation.json.
 */
import { generatePqcKeypair, rotatePqcKeyMsg, rotationSignBytes, pqcSign, fetchPqcStatus, pqcStatusPublicKey, clearPqcStatusCache } from "@qorechain/sdk";
import { loadParticipants, byRole, hexToBytes } from "../src/qorechain/accounts.js";
import { toHex } from "../src/qorechain/hex.js";
import { sendNative } from "../src/qorechain/hybrid-signing.js";
import { DIANA, type Role } from "../src/qorechain/config.js";
import { readFile, writeFile, mkdir, chmod, rm } from "node:fs/promises";

const PENDING_FILE = ".rotation-pending.json";

interface RotationResult {
  role: string;
  qorAddress: string;
  before: { registered: boolean; possessionProven: boolean; keyMatchesLocal: boolean };
  rotated: boolean;
  txHash?: string;
  error?: string;
  newPublicKey?: string;
  after?: { registered: boolean; possessionProven: boolean; keyMatches: boolean; usable: boolean };
}

async function statusFor(qorAddress: string) {
  const st = await fetchPqcStatus({ rest: DIANA.rest, address: qorAddress });
  const pk = pqcStatusPublicKey(st);
  return { registered: st.registered, possessionProven: st.possessionProven === true, algorithmId: st.algorithmId, pubkey: pk };
}

async function main() {
  if (!process.argv.includes("--confirm")) {
    console.error(
      "REFUSING to run: PQ key rotation is a risky, hard-to-reverse operation\n" +
      "(a lost new secret permanently bricks the account's native lane).\n" +
      "Run explicitly with: npx tsx scripts/rotate-pq-keys.ts --confirm [role ...]\n" +
      "The demo preflight (npm run preflight) never rotates keys.",
    );
    process.exit(2);
  }
  const roles = process.argv.slice(process.argv.indexOf("--confirm") + 1) as Role[];
  const participants = await loadParticipants();
  const targets = roles.length ? roles.map((r) => byRole(participants, r)) : participants;
  const results: RotationResult[] = [];
  const keystore = JSON.parse(await readFile(".participants.json", "utf8"));

  for (const p of targets) {
    const before = await statusFor(p.qorAddress);
    const beforeMatches = before.pubkey
      ? toHex(before.pubkey as Uint8Array).toLowerCase() === p.pqcPublicKey.toLowerCase()
      : false;
    const r: RotationResult = {
      role: p.role,
      qorAddress: p.qorAddress,
      before: { registered: before.registered, possessionProven: before.possessionProven, keyMatchesLocal: beforeMatches },
      rotated: false,
    };
    console.log(`\n=== ${p.role} (${p.qorAddress}) ===`);
    console.log(`before: registered=${before.registered} possessionProven=${before.possessionProven} keyMatchesLocal=${beforeMatches}`);

    if (before.possessionProven && beforeMatches) {
      r.error = "already has a proven, matching key — no rotation needed";
      results.push(r);
      console.log(r.error);
      continue;
    }
    if (before.registered && !beforeMatches) {
      r.error = "on-chain key does not match the local key — refusing to rotate blindly (the local secret could not sign the tx anyway)";
      results.push(r);
      console.log(r.error);
      continue;
    }

    try {
      // 1. Generate the new keypair.
      const newKp = generatePqcKeypair();
      const signBytes = rotationSignBytes(DIANA.nativeChainId, 1, p.qorAddress, hexToBytes(p.pqcPublicKey), newKp.publicKey);
      const msg = rotatePqcKeyMsg({
        sender: p.qorAddress,
        oldPublicKey: hexToBytes(p.pqcPublicKey),
        newPublicKey: newKp.publicKey,
        oldSignature: pqcSign(hexToBytes(p.pqcSecretKey), new TextEncoder().encode(signBytes)),
        newSignature: pqcSign(newKp.secretKey, new TextEncoder().encode(signBytes)),
      });

      // 2. WRITE-AHEAD: persist the pending rotation (including the new
      //    secret) BEFORE broadcasting. Mode 0600, gitignored.
      await writeFile(
        PENDING_FILE,
        JSON.stringify({
          note: "PENDING PQ key rotation — if the tx below failed, the on-chain key is STILL the old one and this file can be deleted. If it succeeded, run the promote step or restore from here.",
          createdAt: new Date().toISOString(),
          role: p.role,
          qorAddress: p.qorAddress,
          oldPublicKey: p.pqcPublicKey,
          oldSecretKey: p.pqcSecretKey,
          newPublicKey: toHex(newKp.publicKey),
          newSecretKey: toHex(newKp.secretKey),
          broadcast: null as string | null,
        }, null, 2) + "\n",
      );
      await chmod(PENDING_FILE, 0o600);
      console.log("pending rotation persisted (write-ahead) to .rotation-pending.json");

      // 3. Broadcast (hybrid-signed with the CURRENT key).
      const res = await sendNative(p, [msg], { memo: "poc: rotate pq key (add proof-of-possession)" });
      r.rotated = true;
      r.txHash = res.transactionHash;
      r.newPublicKey = toHex(newKp.publicKey);
      console.log(`rotated: tx=${res.transactionHash}`);
      const pending = JSON.parse(await readFile(PENDING_FILE, "utf8"));
      pending.broadcast = res.transactionHash;
      await writeFile(PENDING_FILE, JSON.stringify(pending, null, 2) + "\n");

      // 4. Verify the on-chain status (bypass any cached answer).
      clearPqcStatusCache();
      const after = await statusFor(p.qorAddress);
      const afterMatches = after.pubkey
        ? toHex(after.pubkey as Uint8Array).toLowerCase() === r.newPublicKey!.toLowerCase()
        : false;
      const usable = after.registered && afterMatches && after.algorithmId === 1 && after.possessionProven;
      r.after = { registered: after.registered, possessionProven: after.possessionProven, keyMatches: afterMatches, usable };
      console.log(`after: registered=${after.registered} possessionProven=${after.possessionProven} keyMatches=${afterMatches} usable=${usable}`);
      if (!usable) throw new Error(`rotation tx included but the new key status is not usable — KEEPING ${PENDING_FILE} for recovery`);

      // 5. Promote: atomically update the keystore, then remove the pending file.
      const entry = keystore.participants.find((x: { role?: string }) => x.role === p.role);
      if (!entry) throw new Error("keystore entry not found");
      entry.pqcPublicKey = r.newPublicKey;
      entry.pqcSecretKey = toHex(newKp.secretKey);
      const tmp = ".participants.json.tmp";
      await writeFile(tmp, JSON.stringify(keystore, null, 2) + "\n");
      await chmod(tmp, 0o600);
      await rm(PENDING_FILE);
      const { rename } = await import("node:fs/promises");
      await rename(tmp, ".participants.json");
      console.log("keystore updated atomically; pending file removed");
    } catch (e) {
      r.error = String(e).slice(0, 400);
      console.error("rotation FAILED:", r.error);
      if (r.rotated) {
        console.error(
          `\nRECOVERY: the new secret is stored in ${PENDING_FILE} (write-ahead).\n` +
          `Restore it into .participants.json for role ${p.role} — do NOT re-broadcast.`,
        );
      }
    }
    results.push(r);
  }

  await mkdir("artifacts", { recursive: true });
  await writeFile("artifacts/pq-key-rotation.json", JSON.stringify({ rotatedAt: new Date().toISOString(), results }, null, 2) + "\n");
  console.log("\nrotation report written to artifacts/pq-key-rotation.json");
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
