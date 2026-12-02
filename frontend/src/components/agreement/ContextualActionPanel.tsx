"use client";

import { useEffect, useState } from "react";
import {
  PenLine,
  AlertOctagon,
  Handshake,
  GitCommitHorizontal,
  CircleCheck,
  PartyPopper,
  Info,
  Clock,
} from "lucide-react";
import { ConfirmationDialog } from "@/components/ui/ConfirmationDialog";
import { TransactionReceipt, type TxRecord } from "@/components/ui/TransactionReceipt";
import { useIdentity } from "@/lib/client/identity";
import { postAction } from "@/lib/client/api";
import { formatMicros, titleCase } from "@/lib/format";
import type { AgreementView, ParticipantView } from "@/lib/types";

type PendingAction =
  | { kind: "approve" }
  | { kind: "open-dispute"; reason: string }
  | { kind: "resolve-dispute"; resumeActive: boolean }
  | { kind: "amend"; quantity: number; unitPriceMicros: string }
  | { kind: "confirm-completion" };

/**
 * Adapts to the agreement state and the connected participant's authority.
 * Every action runs the full lifecycle: review → ML-DSA signature → broadcast
 * → confirmation → state read-back (or a surfaced error).
 */
export function ContextualActionPanel({
  agreement,
  onDone,
}: {
  agreement: AgreementView;
  onDone: () => void;
}) {
  const { connected, address, role } = useIdentity();
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [tx, setTx] = useState<TxRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const me: ParticipantView | null =
    agreement.participants.find(
      (p) => address && p.address.toLowerCase() === address.toLowerCase(),
    ) ?? null;

  const current = agreement.versions[agreement.versions.length - 1];

  // ---- action availability -------------------------------------------------
  const canApprove =
    me != null &&
    !me.approvedCurrentVersion &&
    (agreement.state === "Draft" || agreement.state === "PendingApprovals");
  const canConfirm =
    me != null &&
    agreement.state === "Active" &&
    !me.confirmedCurrentVersion;
  const canOpenDispute =
    me != null && (agreement.state === "Active" || agreement.state === "PendingApprovals");
  const canResolve = me != null && agreement.state === "Disputed";
  const canAmend =
    me != null && (agreement.state === "Active" || agreement.state === "Disputed");

  async function execute(action: PendingAction) {
    if (!address) return;
    setBusy(true);
    setTx({ phase: "signing", label: labelFor(action), txHash: null });
    const res = await postAction(agreement.key, {
      kind: action.kind,
      actor: address,
      reason: action.kind === "open-dispute" ? action.reason : undefined,
      resumeActive: action.kind === "resolve-dispute" ? action.resumeActive : undefined,
      newQuantity: action.kind === "amend" ? action.quantity : undefined,
      newUnitPriceMicros: action.kind === "amend" ? action.unitPriceMicros : undefined,
    });
    if (res.ok && res.txHash) {
      setTx({
        phase: "confirmed",
        label: labelFor(action),
        txHash: res.txHash,
        readBack: readBackText(res),
      });
      setPending(null);
      onDone();
    } else {
      setTx({
        phase: "error",
        label: labelFor(action),
        txHash: res.txHash ?? null,
        error: res.error ?? "Transaction failed.",
      });
      setPending(null);
    }
    setBusy(false);
  }

  // Dispute and amendment forms stage their action in `pending` after the
  // review dialog is confirmed; the effect then runs the transaction flow.
  useEffect(() => {
    if (pending && !busy) {
      const action = pending;
      setPending(null);
      void execute(action);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);

  // ---- disconnected / non-participant --------------------------------------
  if (!connected || !address) {
    return (
      <Panel
        icon={<Info className="h-4 w-4" strokeWidth={2} />}
        title="Actions unavailable"
      >
        <p className="text-[13px] leading-relaxed text-ink-secondary">
          Connect a participant identity to see the actions this agreement
          authorises for you. Approval, dispute and completion rights are
          per-participant and enforced by the contract.
        </p>
      </Panel>
    );
  }

  if (!me) {
    return (
      <Panel
        icon={<AlertOctagon className="h-4 w-4" strokeWidth={2} />}
        title="Not a party to this agreement"
      >
        <p className="text-[13px] leading-relaxed text-ink-secondary">
          {titleCase(role ?? "this identity")} is not a participant of{" "}
          {agreement.agreementId}. Only the agreement's parties can approve,
          dispute, amend or complete it.
        </p>
      </Panel>
    );
  }

  // ---- completed ------------------------------------------------------------
  if (agreement.state === "Completed") {
    return (
      <Panel
        icon={<PartyPopper className="h-4 w-4" strokeWidth={2} />}
        title="Agreement completed"
        accent
      >
        <p className="text-[13px] leading-relaxed text-ink-secondary">
          All {agreement.participants.length} participants independently confirmed
          completion of version {agreement.currentVersion}. The agreement is
          closed on-chain.
        </p>
        <ul className="mt-3 space-y-1.5">
          {agreement.participants.map((p) => (
            <li key={p.address} className="flex items-center gap-2 text-[12.5px]">
              <CircleCheck
                className={[
                  "h-4 w-4",
                  p.confirmedCurrentVersion ? "text-accent-deep" : "text-ink-faint",
                ].join(" ")}
                strokeWidth={2.2}
                aria-hidden
              />
              <span className="text-ink">{p.displayName ?? titleCase(p.role)}</span>
              <span className="text-ink-faint">confirmed completion</span>
            </li>
          ))}
        </ul>
        {tx && <div className="mt-4"><TransactionReceipt tx={tx} /></div>}
      </Panel>
    );
  }

  // ---- active state ----------------------------------------------------------
  const waitingOnOthers =
    (agreement.state === "Draft" || agreement.state === "PendingApprovals") &&
    me.approvedCurrentVersion;

  return (
    <Panel
      icon={<PenLine className="h-4 w-4" strokeWidth={2} />}
      title={`Your position · ${titleCase(me.role)}`}
    >
      {/* state-specific explanation */}
      {agreement.state === "Disputed" && (
        <div className="mb-4 border border-danger/40 bg-danger-surface px-3 py-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-danger">
            Dispute open · instance #{agreement.disputeNonce}
          </p>
          <p className="mt-0.5 font-mono text-[12px] text-danger">
            {agreement.disputeReason ?? "reason not recorded"}
          </p>
          <p className="mt-1.5 text-[12px] leading-relaxed text-ink-secondary">
            Resolution is unanimous and nonce-bound: every participant signs the
            current dispute instance. Resuming restores the pre-dispute state;
            renegotiation keeps the agreement disputed until an amendment
            registers a new version.
          </p>
        </div>
      )}

      {(agreement.state === "PendingApprovals" || agreement.state === "Draft") &&
        agreement.currentVersion > 1 && (
          <div className="mb-4 border border-warning/40 bg-warning-surface px-3 py-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-warning">
              Amendment pending approvals
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">
              Version {agreement.currentVersion} replaces version{" "}
              {agreement.currentVersion - 1} and requires fresh approvals from
              every participant. Version {agreement.currentVersion - 1} approvals
              do not carry over.
            </p>
          </div>
        )}

      <div className="space-y-2.5">
        {canApprove && (
          <ActionTrigger
            label={`Approve version ${agreement.currentVersion}`}
            description={`Sign and record your approval of version ${agreement.currentVersion}. Your ML-DSA-87 signature binds this version's commitment (${short(current?.commitment)}).`}
            call={{
              function: "approve(agreementKey, version, signature)",
              args: [`agreementKey: ${agreement.key}`, `version: ${agreement.currentVersion}`, "signature: ML-DSA-87 (4627 B)"],
            }}
            icon={<PenLine className="h-4 w-4" strokeWidth={2} />}
            primary
            busy={busy}
            onConfirm={() => execute({ kind: "approve" })}
                      />
        )}

        {waitingOnOthers && (
          <div className="flex items-center gap-2 border border-line bg-canvas px-3 py-2.5 text-[12.5px] text-ink-secondary">
            <Clock className="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden />
            You approved version {agreement.currentVersion}. Waiting for{" "}
            {current.requiredApprovals - current.approvalCount} other
            {current.requiredApprovals - current.approvalCount === 1 ? "" : "s"} to
            approve.
          </div>
        )}

        {canConfirm && (
          <ActionTrigger
            label="Confirm completion"
            description={`Confirm that your obligations under version ${agreement.currentVersion} are fulfilled. Completion requires every participant's independent confirmation of THIS version.`}
            call={{
              function: "confirmCompletion(agreementKey, signature)",
              args: [`agreementKey: ${agreement.key}`, "signature: ML-DSA-87 over the version's completion message"],
            }}
            icon={<CircleCheck className="h-4 w-4" strokeWidth={2} />}
            primary
            busy={busy}
            onConfirm={() => execute({ kind: "confirm-completion" })}
                      />
        )}

        {canResolve && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <ActionTrigger
              label="Resume agreement"
              description="Unanimous resolution restoring the state the agreement was in before the dispute (all three participants sign the current dispute instance)."
              call={{
                function: "resolveDispute(agreementKey, resumeActive, signatures)",
                args: [`agreementKey: ${agreement.key}`, "resumeActive: true", "signatures: 3 × ML-DSA-87"],
              }}
              icon={<Handshake className="h-4 w-4" strokeWidth={2} />}
              busy={busy}
              onConfirm={() => execute({ kind: "resolve-dispute", resumeActive: true })}
                          />
            <ActionTrigger
              label="Authorise renegotiation"
              description="Unanimous resolution choosing renegotiation: the agreement stays disputed until an amendment registers a new version with fresh approvals."
              call={{
                function: "resolveDispute(agreementKey, resumeActive, signatures)",
                args: [`agreementKey: ${agreement.key}`, "resumeActive: false", "signatures: 3 × ML-DSA-87"],
              }}
              icon={<Handshake className="h-4 w-4" strokeWidth={2} />}
              busy={busy}
              onConfirm={() => execute({ kind: "resolve-dispute", resumeActive: false })}
                          />
          </div>
        )}

        {canOpenDispute && <OpenDisputeForm onReady={(reason) => setPending({ kind: "open-dispute", reason })} />}

        {canAmend && <AmendForm current={current} onReady={(quantity, price) => setPending({ kind: "amend", quantity, unitPriceMicros: price })} />}
      </div>

      {tx && <div className="mt-4"><TransactionReceipt tx={tx} /></div>}
    </Panel>
  );
}

function short(hash: string | undefined): string {
  if (!hash) return "…";
  return `${hash.slice(0, 10)}…${hash.slice(-6)}`;
}

function labelFor(action: PendingAction): string {
  switch (action.kind) {
    case "approve":
      return "Recording approval";
    case "open-dispute":
      return "Opening dispute";
    case "resolve-dispute":
      return action.resumeActive ? "Resuming agreement" : "Authorising renegotiation";
    case "amend":
      return "Registering amendment";
    case "confirm-completion":
      return "Confirming completion";
  }
}

function readBackText(res: { stateAfter?: { state: string; version: number; approvalCount: number; completionConfirmations: number } }): string | null {
  if (!res.stateAfter) return null;
  const s = res.stateAfter;
  return `${s.state} · version ${s.version} · ${s.approvalCount}/${3} approvals · ${s.completionConfirmations}/3 completion confirmations`;
}

function Panel({
  icon,
  title,
  children,
  accent,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
  accent?: boolean;
}) {
  return (
    <section
      className={[
        "border bg-surface",
        accent ? "border-line-strong shadow-hard-sm" : "border-line",
      ].join(" ")}
      aria-label={title}
    >
      <div
        className={[
          "flex items-center gap-2 border-b px-4 py-3",
          accent ? "border-line bg-accent" : "border-line",
        ].join(" ")}
      >
        <span className={accent ? "text-ink" : "text-ink-secondary"}>{icon}</span>
        <h2 className="text-[13px] font-semibold tracking-tight text-ink">{title}</h2>
      </div>
      <div className="px-4 py-4">{children}</div>
    </section>
  );
}

/** Button that opens the review dialog, then confirms into the action flow. */
function ActionTrigger({
  label,
  description,
  call,
  icon,
  primary,
  busy,
  onConfirm,
}: {
  label: string;
  description: string;
  call: { function: string; args: string[] };
  icon: React.ReactNode;
  primary?: boolean;
  busy: boolean;
  onConfirm: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => setOpen(true)}
        className={[
          "btn-hard flex w-full items-center justify-center gap-2 px-4 py-2.5 text-[13.5px] font-medium",
          primary ? "bg-ink text-white" : "bg-surface text-ink",
        ].join(" ")}
      >
        {icon}
        {label}
      </button>
      <ConfirmationDialog
        open={open}
        title={label}
        description={description}
        call={call}
        confirmLabel="Sign and broadcast"
        busy={busy}
        onCancel={() => setOpen(false)}
        onConfirm={() => {
          setOpen(false);
          onConfirm();
        }}
      />
    </>
  );
}

/** Dispute form: reason tag is a required, short ASCII tag (on-chain field). */
function OpenDisputeForm({ onReady }: { onReady: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  const valid = reason.trim().length >= 3 && reason.length <= 64;
  return (
    <div className="border border-line px-3.5 py-3">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
        Report delivery issue / open dispute
      </p>
      <label htmlFor="dispute-reason" className="mt-2 block text-[12px] text-ink-secondary">
        Reason tag (short ASCII, stored on-chain — keep detail off-chain)
      </label>
      <input
        id="dispute-reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="e.g. delivery-confirmed-92-of-100"
        maxLength={64}
        className="mt-1.5 w-full border border-line bg-canvas px-2.5 py-2 font-mono text-[12.5px] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
      />
      <button
        type="button"
        disabled={!valid}
        onClick={() => setOpen(true)}
        className="btn-hard mt-2.5 flex w-full items-center justify-center gap-2 bg-surface px-4 py-2.5 text-[13.5px] font-medium text-ink"
      >
        <AlertOctagon className="h-4 w-4" strokeWidth={2} />
        Open dispute
      </button>
      <ConfirmationDialog
        open={open}
        title="Open dispute"
        description={`Open a dispute on ${reason.trim()}. Any participant may open a dispute; it increments the dispute nonce and pauses the lifecycle until unanimously resolved.`}
        call={{
          function: "openDispute(agreementKey, reason)",
          args: [`agreementKey: (this agreement)`, `reason: "${reason.trim()}"`],
        }}
        confirmLabel="Sign and broadcast"
        busy={false}
        onCancel={() => setOpen(false)}
        onConfirm={() => {
          setOpen(false);
          onReady(reason.trim());
        }}
      />
    </div>
  );
}

/** Amendment form: new terms → SHAKE-256 commitment → new version. */
function AmendForm({
  current,
  onReady,
}: {
  current: AgreementView["versions"][number] | undefined;
  onReady: (quantity: number, unitPriceMicros: string) => void;
}) {
  const terms = current?.terms;
  const [quantity, setQuantity] = useState(terms ? String(terms.quantity) : "");
  const [price, setPrice] = useState(terms ? String(Number(terms.unitPriceMicros) / 1_000_000) : "");
  const [open, setOpen] = useState(false);
  const q = parseInt(quantity, 10);
  const p = parseFloat(price);
  const valid = Number.isFinite(q) && q > 0 && Number.isFinite(p) && p > 0;
  const micros = valid ? String(Math.round(p * 1_000_000)) : "0";

  return (
    <div className="border border-line px-3.5 py-3">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
        Amend agreement
      </p>
      <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">
        An amendment registers a NEW version with a new commitment. All previous
        approvals are invalidated; every participant must approve the new terms.
      </p>
      <div className="mt-2.5 grid grid-cols-2 gap-2.5">
        <div>
          <label htmlFor="amend-quantity" className="block text-[11.5px] text-ink-secondary">
            Quantity (units)
          </label>
          <input
            id="amend-quantity"
            type="number"
            min={1}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="mt-1 w-full border border-line bg-canvas px-2.5 py-2 font-mono text-[12.5px] text-ink focus:border-ink focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="amend-price" className="block text-[11.5px] text-ink-secondary">
            Unit price ({terms?.currency ?? "USDC"})
          </label>
          <input
            id="amend-price"
            type="number"
            min={0}
            step="0.01"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="mt-1 w-full border border-line bg-canvas px-2.5 py-2 font-mono text-[12.5px] text-ink focus:border-ink focus:outline-none"
          />
        </div>
      </div>
      {valid && (
        <p className="mt-2 font-mono text-[11.5px] text-ink-secondary">
          New total: {formatMicros((BigInt(micros) * BigInt(q)).toString())}
        </p>
      )}
      <button
        type="button"
        disabled={!valid}
        onClick={() => setOpen(true)}
        className="btn-hard mt-2.5 flex w-full items-center justify-center gap-2 bg-surface px-4 py-2.5 text-[13.5px] font-medium text-ink"
      >
        <GitCommitHorizontal className="h-4 w-4" strokeWidth={2} />
        Propose amendment
      </button>
      <ConfirmationDialog
        open={open}
        title="Amend agreement"
        description={`Register version ${(current?.version ?? 1) + 1} with ${q.toLocaleString("en-US")} units at ${formatMicros(micros)} per unit. This creates a new commitment and returns the agreement to PendingApprovals.`}
        call={{
          function: "amendAgreement(agreementKey, newCommitment)",
          args: [
            `agreementKey: (this agreement)`,
            `newCommitment: SHAKE-256(canonical terms v${(current?.version ?? 1) + 1})`,
          ],
        }}
        confirmLabel="Sign and broadcast"
        busy={false}
        onCancel={() => setOpen(false)}
        onConfirm={() => {
          setOpen(false);
          onReady(q, micros);
        }}
      />
    </div>
  );
}
