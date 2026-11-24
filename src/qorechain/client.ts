import { createClient, type QoreChainClient } from "@qorechain/sdk";
import { DIANA } from "./config.js";

/**
 * A read client for the Diana testnet (REST + EVM JSON-RPC + consensus RPC).
 */
export function dianaClient(): QoreChainClient {
  return createClient({
    network: "testnet",
    endpoints: {
      rest: DIANA.rest,
      rpc: DIANA.rpc,
      evmRpc: DIANA.evmRpc,
    },
  });
}

/** POST an eth_ JSON-RPC call straight at the EVM endpoint. */
export async function evmRpc<T = unknown>(
  method: string,
  params: unknown[],
): Promise<T> {
  const res = await fetch(DIANA.evmRpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body = (await res.json()) as { result?: T; error?: { message: string } };
  if (body.error) throw new Error(`evmRpc ${method}: ${body.error.message}`);
  return body.result as T;
}

/** GET a REST (LCD) route. Throws with status + body text on failure. */
export async function restGet<T = unknown>(path: string): Promise<T> {
  const res = await fetch(`${DIANA.rest}${path}`);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`REST ${path}: HTTP ${res.status} ${text.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

/**
 * Native balance in uqor. Diana does NOT implement the single-denom bank
 * route (`/balances/{addr}/{denom}` → code 12 Not Implemented), so we list
 * all balances and filter. Cross-checked against EVM `eth_getBalance`
 * (1 uqor = 10^12 wei).
 */
export async function getUqorBalance(qorAddress: string): Promise<bigint> {
  const res = await restGet<{ balances: { denom: string; amount: string }[] }>(
    `/cosmos/bank/v1beta1/balances/${qorAddress}`,
  );
  const entry = res.balances.find((b) => b.denom === "uqor");
  return BigInt(entry?.amount ?? "0");
}
