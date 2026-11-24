import {
  EthNativeSigner,
  resolveSignBytesVersion,
  buildRegisterPqcKeyMsg,
  isUpgradeApplied,
  CHAIN_UPGRADE_V3_2_3,
  signProofOfPossession,
  fetchPqcStatus,
  pqcStatusPublicKey,
  clearPqcStatusCache,
  type EncodeObject,
  type EthBroadcaster,
  type StdFee,
} from "@qorechain/sdk";
import type { Participant } from "./accounts.js";
import { hexToBytes } from "./accounts.js";
import { DIANA } from "./config.js";
import { restGet } from "./client.js";

/**
 * Eth-native signing path for unified accounts.
 *
 * The participants' keys are unified eth_secp256k1 keys: their on-chain
 * identity is keccak-based (`0x…` / `qor1tq…`), NOT the cosmos-style
 * ripemd160(sha256(compressed)) address that cosmjs's DirectSecp256k1Wallet
 * (and therefore `directSignerFromPrivateKey` / `TxClient.connect`) computes.
 * Using the cosmjs path would sign from an address that holds no funds.
 *
 * The SDK's purpose-built lane for unified accounts is `EthNativeSigner`
 * (keccak256 SignDoc hash, `/cosmos.evm.crypto.v1.ethsecp256k1.PubKey` pubkey
 * type, ML-DSA-87 hybrid extension), broadcast through an `EthBroadcaster`.
 */

/** The participant as an `EthSigningKey` (hex strings + PQ keypair). */
export function ethSigningKeyFor(p: Participant) {
  return {
    privateKey: p.privateKey,
    publicKey: p.publicKey,
    pqc: {
      publicKey: hexToBytes(p.pqcPublicKey),
      secretKey: hexToBytes(p.pqcSecretKey),
    },
  };
}

export function ethNativeSignerFor(p: Participant): EthNativeSigner {
  return new EthNativeSigner(
    { privateKey: p.privateKey, publicKey: p.publicKey, pqc: ethSigningKeyFor(p).pqc, cosmos: p.qorAddress, evm: p.evmAddress } as never,
    { rest: DIANA.rest },
  );
}

function b64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

async function rpc<T>(method: string, params: unknown): Promise<T> {
  const res = await fetch(DIANA.rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body = (await res.json()) as { result?: T; error?: { message: string } };
  if (body.error) throw new Error(`rpc ${method}: ${body.error.message}`);
  return body.result as T;
}

/**
 * An `EthBroadcaster` over the consensus RPC: `broadcast_tx_sync` followed by
 * polling `tx` until the transaction is included in a block.
 */
export function cometBroadcaster(timeoutMs = 90_000, pollMs = 1_500): EthBroadcaster {
  return {
    async broadcastTx(txBytes): Promise<{
      code: number;
      transactionHash: string;
      height?: number;
      gasUsed?: bigint;
      gasWanted?: bigint;
      rawLog?: string;
    }> {
      const submitted = await rpc<{ code: number; log: string; hash: string }>(
        "broadcast_tx_sync",
        { tx: b64(txBytes) },
      );
      const hashUpper = submitted.hash.toUpperCase();
      if (submitted.code !== 0) {
        // Check-code failure (e.g. invalid tx): no hash to wait for.
        return { code: submitted.code, transactionHash: hashUpper, rawLog: submitted.log };
      }
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, pollMs));
        // Poll inclusion over REST (the EVM JSON-RPC endpoint does not expose
        // the CometBFT `tx` method).
        try {
          const t = await restGet<{ tx_response: { code: number; height: string; log: string; gas_used: string; gas_wanted: string } }>(
            `/cosmos/tx/v1beta1/txs/${hashUpper}`,
          );
          const tr = t.tx_response;
          return {
            code: Number(tr.code),
            transactionHash: hashUpper,
            height: Number(tr.height),
            gasUsed: BigInt(tr.gas_used),
            gasWanted: BigInt(tr.gas_wanted),
            rawLog: tr.log,
          };
        } catch {
          // not yet in a block — keep polling
        }
      }
      throw new Error(`tx ${hashUpper} not included within ${timeoutMs}ms`);
    },
  };
}

/** The hybrid sign-bytes form the network currently verifies ("v2" on Diana). */
export function signBytesVersion(): Promise<"v1" | "v2"> {
  return resolveSignBytesVersion({ chainId: DIANA.nativeChainId, rest: DIANA.rest }) as Promise<"v1" | "v2">;
}

/** Account number + sequence for an eth-native account (REST auth query). */
export async function fetchAccountInfo(qorAddress: string): Promise<{ accountNumber: bigint; sequence: bigint }> {
  const res = await restGet<{ account: { account_number?: string; sequence?: string } }>(
    `/cosmos/auth/v1beta1/accounts/${qorAddress}`,
  );
  // The REST gateway returns snake_case JSON; accountAuthInfo expects decoded
  // protobuf camelCase, so parse the two fields directly.
  const accountNumber = res.account.account_number;
  const sequence = res.account.sequence;
  if (accountNumber === undefined || sequence === undefined) {
    throw new Error(`auth query for ${qorAddress} returned no account_number/sequence`);
  }
  return { accountNumber: BigInt(accountNumber), sequence: BigInt(sequence) };
}

const DEFAULT_FEE: StdFee = {
  gas: "500000",
  amount: [{ denom: DIANA.denom, amount: "75000" }], // 0.15 uqor/gas × 500k
};

/** Sign (hybrid) and broadcast native messages from a participant. */
export async function sendNative(
  p: Participant,
  messages: readonly EncodeObject[],
  opts: { fee?: StdFee; memo?: string } = {},
): Promise<{ transactionHash: string; height?: number; gasUsed?: bigint; rawLog?: string }> {
  const { accountNumber, sequence } = await fetchAccountInfo(p.qorAddress);
  const signer = ethNativeSignerFor(p);
  const res = await signer.signAndBroadcast(cometBroadcaster(), {
    chainId: DIANA.nativeChainId,
    accountNumber,
    sequence,
    messages,
    fee: opts.fee ?? DEFAULT_FEE,
    memo: opts.memo ?? "",
  });
  if (res.code !== 0) throw new Error(`tx failed code=${res.code}: ${res.rawLog?.slice(0, 300)}`);
  return res;
}

export interface PqcRegistrationResult {
  /** True when the key was already registered before this call. */
  alreadyRegistered: boolean;
  /** Registration tx hash, when this call performed the registration. */
  txHash?: string;
  /** The on-chain status, re-read after any transaction. */
  registered: boolean;
  /** On-chain public key equals the locally held public key. */
  keyMatches: boolean;
  /** On-chain algorithm id (1 = ML-DSA-87). */
  algorithmId?: number;
  /** The chain has a proof of possession for the registered key. */
  possessionProven: boolean;
  /**
   * True only when registered ∧ keyMatches ∧ algorithmId==1 ∧
   * possessionProven — i.e. the key is usable by contracts that enforce
   * possessionProven (as PqcVerifier does).
   */
  usable: boolean;
  /** When usable=false, the actionable reason. */
  reason?: string;
}

/**
 * Read the FULL on-chain PQC key status and judge usability the way the
 * on-chain verifier (PqcVerifier) does.
 */
export async function pqcRegistrationStatus(p: Participant): Promise<PqcRegistrationResult> {
  const status = await fetchPqcStatus({ rest: DIANA.rest, address: p.qorAddress });
  const onChain = pqcStatusPublicKey(status);
  const keyMatches = onChain ? Buffer.from(onChain).equals(Buffer.from(hexToBytes(p.pqcPublicKey))) : false;
  const algoOk = status.algorithmId === undefined || status.algorithmId === 1;
  const usable = status.registered && keyMatches && algoOk && status.possessionProven === true;
  let reason: string | undefined;
  if (!status.registered) reason = "no PQC key registered on chain";
  else if (!keyMatches) reason = "registered PQC key does NOT match the locally held key";
  else if (!algoOk) reason = `registered algorithm id ${status.algorithmId} is not ML-DSA-87 (1)`;
  else if (status.possessionProven !== true)
    reason =
      "registered key has NO proof-of-possession on chain: contracts that check " +
      "possessionProven (PqcVerifier) will reject signatures made with it. Fix by " +
      "rotating to a new key WITH a proof of possession (MsgRotatePQCKey, dual-signed) — " +
      "see scripts/rotate-pq-keys.ts. Persist the new secret BEFORE broadcasting.";
  return {
    alreadyRegistered: status.registered,
    registered: status.registered,
    keyMatches,
    algorithmId: status.algorithmId,
    possessionProven: status.possessionProven === true,
    usable,
    reason,
  };
}

/**
 * Register the participant's ML-DSA-87 key on-chain (Phase C).
 *
 * Success is judged by the FULL on-chain status, not by the broadcast result:
 * a key counts as registered only when it is registered, matches the locally
 * held public key, uses algorithm id 1 (ML-DSA-87) and has
 * `possessionProven == true` — the same conditions the on-chain verifier
 * enforces. Registration itself is classical-signed (`signMode: "classical"`
 * — the bootstrap exemption; a hybrid signature over a not-yet-registered key
 * could not be verified). Proof-of-possession is included when the network
 * has applied chain v3.2.3.
 *
 * Throws an actionable error when the key is registered but NOT usable
 * (e.g. missing proof-of-possession) — it does NOT silently report success.
 */
export async function registerPqcKey(p: Participant): Promise<PqcRegistrationResult> {
  const pre = await pqcRegistrationStatus(p);
  if (pre.registered && pre.keyMatches && pre.usable) {
    return { ...pre, alreadyRegistered: true };
  }
  if (pre.registered && pre.keyMatches && !pre.usable) {
    // Registered but unusable (possession not proven, or wrong algorithm):
    // fail loudly with the recovery path instead of pretending success.
    throw new Error(`PQC key for ${p.role} (${p.qorAddress}) is NOT usable: ${pre.reason}`);
  }
  if (pre.registered && !pre.keyMatches) {
    throw new Error(`registered PQ key for ${p.role} does NOT match the locally derived key: ${pre.reason}`);
  }

  const popApplied = await isUpgradeApplied({ rest: DIANA.rest, upgrade: CHAIN_UPGRADE_V3_2_3 });
  const proofOfPossession = popApplied
    ? signProofOfPossession({
        chainId: DIANA.nativeChainId,
        account: p.qorAddress,
        keypair: ethSigningKeyFor(p).pqc,
      })
    : undefined;

  const msg = buildRegisterPqcKeyMsg(p.qorAddress, {
    pqcKeypair: ethSigningKeyFor(p).pqc,
    ecdsaPubkey: hexToBytes(p.publicKey),
    keyType: "hybrid",
    proofOfPossession,
  });
  // Registration is classical-only (no PQC extension on the bootstrap tx).
  const { accountNumber, sequence } = await fetchAccountInfo(p.qorAddress);
  const signer = new EthNativeSigner(
    { privateKey: p.privateKey, publicKey: p.publicKey, cosmos: p.qorAddress, evm: p.evmAddress } as never,
    { rest: DIANA.rest, signMode: "classical" },
  );
  const res = await signer.signAndBroadcast(cometBroadcaster(), {
    chainId: DIANA.nativeChainId,
    accountNumber,
    sequence,
    messages: [msg],
    fee: DEFAULT_FEE,
    memo: "qorechain-coordination-poc:phase-C pqc key registration",
  });
  if (res.code !== 0) throw new Error(`registration failed code=${res.code}: ${res.rawLog?.slice(0, 300)}`);

  // A successful broadcast is NOT success: re-read the full on-chain status
  // (bypassing any cached answer) and require the usable conditions.
  clearPqcStatusCache();
  const post = await pqcRegistrationStatus(p);
  if (!post.usable) {
    throw new Error(
      `registration tx ${res.transactionHash} included but the on-chain key status is not usable: ${post.reason ?? "unknown"}`,
    );
  }
  return { ...post, alreadyRegistered: false, txHash: res.transactionHash };
}
