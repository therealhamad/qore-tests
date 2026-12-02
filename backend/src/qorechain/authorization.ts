import { openEvmWindowMsg, closeEvmWindowMsg, fetchEvmWindow } from "@qorechain/sdk";
import type { EncodeObject } from "@cosmjs/proto-signing";
import type { Participant } from "./accounts.js";
import { DIANA } from "./config.js";

/**
 * Build the MsgOpenEVMWindow message for a participant.
 *
 * The window is the chain's EVM-lane authorization: a hybrid-signed native
 * message that admits plain EVM transactions from this account for a bounded
 * number of blocks, transactions and total spend.
 *
 * ACCOUNTING SEMANTICS (verified live on Diana, keep in sync with the chain):
 *  - `maxValue` is denominated in **uqor** (1 QOR = 10^6 uqor; 1 uqor = 10^12
 *    wei).
 *  - Every admitted transaction consumes `value(uqor) +
 *    gasLimit × maxFeePerGas / 10^12` from the window's remaining budget —
 *    i.e. the chain reserves the MAXIMUM possible fee (gasLimit × maxFeePerGas
 *    in wei), NOT the actual gas spent. This is intentionally conservative:
 *    the window limits worst-case spend, not exact expenditure.
 *  - The budget accumulates across multiple transactions until `maxTxs` or
 *    exhaustion; an exhausted window rejects further txs with an explicit
 *    "EVM authorisation window exhausted" error.
 *  - `allowedTargets` is an ALLOWLIST: a tx to any other address is rejected
 *    ("the window does not list <addr> as an allowed recipient"). An EMPTY
 *    list means UNRESTRICTED targets (verified live: contract creation and
 *    arbitrary recipients are admitted) — never pass an empty list unless an
 *    unrestricted window is intended.
 *  - Opening a new window while one is live replaces/extends the account's
 *    active window (the REST read shows the latest one); expired windows are
 *    simply gone (`found=false live=false`) and a new one must be opened.
 *
 * Sizing rule used by the demo: count the EVM calls the flow will make, use a
 * realistic gasLimit per call (1M covers the registry's PQ-verification
 * calls), multiply by the node's `maxFeePerGas`, add headroom, and cap by
 * `maxTxs`.
 */
export function openWindowMessage(
  participant: Participant,
  opts: {
    blocks: number;
    maxTxs: number;
    /** uqor. value + gasLimit×maxFeePerGas for every admitted tx, summed. */
    maxValue: bigint;
    allowedTargets?: string[];
  },
): EncodeObject {
  return openEvmWindowMsg({
    sender: participant.qorAddress,
    blocks: opts.blocks,
    maxTxs: opts.maxTxs,
    maxValue: opts.maxValue,
    allowedTargets: opts.allowedTargets ?? [],
  });
}

export function closeWindowMessage(participant: Participant): EncodeObject {
  return closeEvmWindowMsg(participant.qorAddress);
}

/** Read the participant's window from the REST endpoint. */
export async function getWindow(participant: Participant) {
  return fetchEvmWindow({ rest: DIANA.rest, address: participant.qorAddress });
}
