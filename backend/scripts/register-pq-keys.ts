/**
 * Phase C — register each participant's ML-DSA-87 public key on Diana.
 *
 * Per participant:
 *  1. Read pre-registration status (expect unregistered for fresh accounts;
 *     accounts created through the wallet dashboard may already be registered).
 *  2. Register via the official path: MsgRegisterPQCKeyV2 with a proof of
 *     possession (chain v3.2.3), classical-signed through the eth-native lane
 *     (the bootstrap exemption — a hybrid signature over a not-yet-registered
 *     key could not be verified).
 *  3. Re-read the status over REST and compare the returned public key with
 *     the locally held public key, byte for byte.
 *
 * Negative test: key status lookup semantics (registered vs unregistered).
 *
 * Results written to artifacts/key-registration.json.
 */
import { registerPqcKey } from "../src/qorechain/hybrid-signing.js";
import { loadParticipants, hexToBytes } from "../src/qorechain/accounts.js";
import { fetchPqcStatus, pqcStatusPublicKey } from "@qorechain/sdk";
import { DIANA } from "../src/qorechain/config.js";
import { mkdir, writeFile } from "node:fs/promises";

interface RoleResult {
  role: string;
  qorAddress: string;
  preStatus: { registered: boolean; hasPubkey: boolean };
  registration: { alreadyRegistered: boolean; txHash?: string; keyMatches?: boolean; possessionProven?: boolean; usable?: boolean };
  postStatus: { registered: boolean; algorithmId?: number; pubkeyMatches?: boolean };
  error?: string;
}

async function main() {
  const participants = await loadParticipants();
  const results: RoleResult[] = [];

  for (const p of participants) {
    console.log(`\n=== ${p.role} (${p.qorAddress}) ===`);
    const r: RoleResult = {
      role: p.role,
      qorAddress: p.qorAddress,
      preStatus: { registered: false, hasPubkey: false },
      registration: { alreadyRegistered: false },
      postStatus: { registered: false },
    };
    try {
      // 1. Pre-registration status (also covers the unregistered-lookup test
      //    on first run).
      const pre = await fetchPqcStatus({ rest: DIANA.rest, address: p.qorAddress });
      r.preStatus = {
        registered: pre.registered,
        hasPubkey: Boolean(pqcStatusPublicKey(pre)),
      };
      console.log(`pre-registration status: registered=${pre.registered}`);

      // 2. Register (idempotent; proof of possession when the chain has v3.2.3).
      const reg = await registerPqcKey(p);
      r.registration = {
        alreadyRegistered: reg.alreadyRegistered,
        txHash: reg.txHash,
        keyMatches: reg.keyMatches,
        possessionProven: reg.possessionProven,
        usable: reg.usable,
      };
      console.log(
        `registration: alreadyRegistered=${reg.alreadyRegistered} txHash=${reg.txHash ?? "-"} keyMatches=${reg.keyMatches} possessionProven=${reg.possessionProven} usable=${reg.usable}`,
      );

      // 3. Post-registration verification: compare returned pubkey with ours.
      const post = await fetchPqcStatus({ rest: DIANA.rest, address: p.qorAddress });
      const returned = pqcStatusPublicKey(post);
      const matches = returned
        ? Buffer.from(returned).equals(Buffer.from(hexToBytes(p.pqcPublicKey)))
        : undefined;
      r.postStatus = {
        registered: post.registered,
        algorithmId: post.algorithmId,
        pubkeyMatches: matches,
      };
      console.log(
        `post-registration: registered=${post.registered} algo=${post.algorithmId} pubkeyMatches=${matches}`,
      );
      if (matches === false) throw new Error("registered pubkey does NOT match local key");
    } catch (e) {
      r.error = String(e).slice(0, 500);
      console.error(`ERROR for ${p.role}:`, r.error);
    }
    results.push(r);
  }

  await mkdir("artifacts", { recursive: true });
  await writeFile(
    "artifacts/key-registration.json",
    JSON.stringify({ updatedAt: new Date().toISOString(), registrations: results }, null, 2) + "\n",
  );
  console.log("\nResults written to artifacts/key-registration.json");
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
