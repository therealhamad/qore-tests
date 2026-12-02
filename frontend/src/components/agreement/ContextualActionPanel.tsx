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
  KeyRound,
  ShieldCheck,
} from "lucide-react";
import { ConfirmationDialog } from "@/components/ui/ConfirmationDialog";
import { TransactionReceipt, type TxRecord } from "@/components/ui/TransactionReceipt";
import { useIdentity } from "@/lib/client/identity";
import { useWallet, walletCanAuthorize } from "@/lib/client/wallet";
import { runWalletAction, type WalletFlowStep } from "@/lib/client/wallet-flow";
import { useWindow } from "@/lib/client/use-window";
import { postAction } from "@/lib/client/api";
import { formatMicros, titleCase } from "@/lib/format";
import type { AgreementView, ParticipantView } from "@/lib/types";

type PendingAction =
  | { kind: "approve" }
  | { kind: "open-dispute"; reason: string; category: string; evidenceNote: string }
  | { kind: "resolve-dispute"; resumeActive: boolean }
  | { kind: "amend"; quantity: number; unitPriceMicros: string }
  | { kind: "confirm-completion" };

/**
 * Adapts to the agreement state and the connected participant's authority.
 * Every action runs the full lifecycle: review → ML-DSA signature → broadcast
 * → confirmation → state read-back (or a surfaced error). Eligibility is
 * derived from contract state and re-enforced server-side.
 */
export function ContextualActionPanel({
  agreement,
  onDone,
}: {
  agreement: AgreementView;
  onDone: () => void;
}) {
  const { connected, address, role } = useIdentity();
  const wallet = useWallet();
  const [walletPhase, setWalletPhase] = useState<WalletFlowStep["phase"] | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [tx, setTx] = useState<TxRecord | null>(null);
  const [busy, setBusy] = useState(false);

  // ---- signing path --------------------------------------------------------
  // A connected QoreX wallet that matches this participant with a verified
  // on-chain key signs the agreement authorization itself. The demo identity
  // path (server-held testnet keys) is used only when no wallet authorizes,
  // and is always labeled as demo signing. A connected wallet never silently
  // falls back to server-held signing.
  const walletAuthorizesHere =
    walletCanAuthorize(wallet) &&
    wallet.match?.evmAddress != null;
  const walletSigningAvailable = walletAuthorizesHere && wallet.canSignArbitrary;
  const walletSigningBlocked =
    walletAuthorizesHere && !wallet.canSignArbitrary;

  // The effective participant: the verified wallet account when one is
  // connected and matched; otherwise the demo identity. A URL parameter or a
  // dropdown selection alone never grants authorization here.
  const effectiveAddress =
    (walletAuthorizesHere ? wallet.match!.evmAddress : address) ?? null;
  const windowState = useWindow(effectiveAddress);

  const me: ParticipantView | null =
    agreement.participants.find(
      (p) => effectiveAddress && p.address.toLowerCase() === effectiveAddress.toLowerCase(),
    ) ?? null;

  const current = agreement.versions[agreement.versions.length - 1];

  // ---- action availability (contract-derived; re-enforced server-side) -----
  const canApprove =
    me != null &&
    !me.approvedCurrentVersion &&
    (agreement.state === "Draft" || agreement.state === "PendingApprovals");
  const canConfirm =
    me != null &&
    agreement.state === "Active" &&
    !me.confirmedCurrentVersion;
  const canOpenDispute =
    me != null &&
    (agreement.state === "Active" ||
      agreement.state === "PendingApprovals" ||
      agreement.state === "Draft");
  const canResolve = me != null && agreement.state === "Disputed";
  const canAmend =
    me != null && (agreement.state === "Active" || agreement.state === "Disputed");

  async function execute(action: PendingAction) {
    if (!effectiveAddress) return;
    setBusy(true);
    setTx({ phase: "signing", label: labelFor(action), txHash: null });
    const res = await postAction(agreement.key, {
      kind: action.kind,
      actor: effectiveAddress,
      reason: action.kind === "open-dispute" ? action.reason : undefined,
      category: action.kind === "open-dispute" ? action.category : undefined,
      evidenceNote: action.kind === "open-dispute" ? action.evidenceNote : undefined,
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

  /**
   * Wallet path: the participant's own QoreX wallet signs the ML-DSA-87
   * authorization and broadcasts the EVM transaction. The server verifies
   * the signature against the on-chain registered key and confirms the
   * receipt — it never signs or broadcasts here.
   */
  async function executeWallet(action: PendingAction) {
    if (!wallet.evmAddress) return;
    const native = window.qorex?.native;
    const evm = window.qorex?.evm;
    if (!native?.signArbitrary || !evm) {
      setTx({
        phase: "error",
        label: labelFor(action),
        txHash: null,
        error: "QoreX message signing is not available in this wallet build.",
      });
      return;
    }
    setBusy(true);
    setWalletPhase("requesting-message");
    setTx({ phase: "signing", label: `${labelFor(action)} · wallet-signed`, txHash: null });
    const result = await runWalletAction({
      agreementKey: agreement.key,
      kind: action.kind === "confirm-completion" ? "confirm-completion" : "approve",
      evmAddress: wallet.evmAddress,
      qorAddress: wallet.qorAddress ?? "",
      native: native as Parameters<typeof runWalletAction>[0]["native"],
      evm: evm as Parameters<typeof runWalletAction>[0]["evm"],
      registryAddress: agreement.network.registryAddress,
      onPhase: (phase) => setWalletPhase(phase),
    });
    setWalletPhase(null);
    if (result.ok) {
      setTx({
        phase: "confirmed",
        label: `${labelFor(action)} · wallet-signed`,
        txHash: result.txHash,
        readBack: result.readBack
          ? (readBackText({ stateAfter: result.readBack as Parameters<typeof readBackText>[0]["stateAfter"] }))
          : null,
      });
      setPending(null);
      onDone();
    } else {
      setTx({
        phase: "error",
        label: `${labelFor(action)} · wallet-signed`,
        txHash: result.txHash ?? null,
        error: result.error,
      });
      setPending(null);
    }
    setBusy(false);
  }

  // Dispute and amendment forms stage their action after the review dialog is
  // confirmed; the effect then runs the transaction flow.
  function runStaged(action: PendingAction) {
    setPending(action);
  }

  useEffect(() => {
    if (pending && !busy) {
      const action = pending;
      setPending(null);
      if (
        walletSigningAvailable &&
        (action.kind === "approve" || action.kind === "confirm-completion")
      ) {
        void executeWallet(action);
      } else {
        void execute(action);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);

  // ---- disconnected / non-participant --------------------------------------
  if (!effectiveAddress) {
    return (
      <Panel icon={<Info className="h-4 w-4" strokeWidth={2} />} title="Actions unavailable">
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
          {agreement.agreementId}. Only the agreement&apos;s parties can approve,
          dispute, amend or complete it.
        </p>
      </Panel>
    );
  }

  const showWindow =
    canApprove || canConfirm || canOpenDispute || canResolve || canAmend;

  // ---- completed ------------------------------------------------------------
  if (agreement.state === "Completed") {
    return (
      <Panel icon={<PartyPopper className="h-4 w-4" strokeWidth={2} />} title="Agreement completed" accent>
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
              <span className="text-ink-secondary">confirmed completion</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[11.5px] leading-relaxed text-ink-faint">
          Completion confirmations record each participant&apos;s confirmation of
          the agreed obligation. They are not an independent verification of
          physical delivery, service quality or payment.
        </p>
        {tx && <div className="mt-4"><TransactionReceipt tx={tx} /></div>}
      </Panel>
    );
  }

  return (
    <Panel icon={<PenLine className="h-4 w-4" strokeWidth={2} />} title={`Your position · ${titleCase(me.role)}`}>
      {/* Dispute context */}
      {agreement.state === "Disputed" && agreement.dispute && (
        <DisputeCard agreement={agreement} />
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
        {/* Signing path disclosure — which key will authorize these actions. */}
        {walletSigningAvailable ? (
          <p className="flex items-start gap-2 border border-line bg-canvas px-3 py-2 text-[11.5px] leading-snug text-ink-secondary">
            <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0 text-accent-deep" strokeWidth={2} aria-hidden />
            <span>
              <span className="font-semibold text-ink">Wallet signing.</span> Your
              QoreX wallet signs the agreement authorization with your own
              registered ML-DSA-87 key and broadcasts the transaction. The
              server verifies but never signs.
            </span>
          </p>
        ) : walletSigningBlocked ? (
          <p className="border border-warning/40 bg-warning-surface px-3 py-2 text-[11.5px] leading-snug text-warning">
            Your QoreX wallet is connected and verified, but this wallet build
            does not expose message signing yet, so agreement signatures cannot
            be requested from it. Actions below would use the server-held demo
            keys — they are labeled as demo-signed.
          </p>
        ) : (
          <p className="flex items-start gap-2 border border-line bg-canvas px-3 py-2 text-[11.5px] leading-snug text-ink-secondary">
            <Info className="mt-px h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
            <span>
              <span className="font-semibold text-ink">Demo signing.</span> This
              session uses the server-held testnet keys of the demo identity.
              Connect a QoreX wallet matching this participant to sign with
              your own key instead.
            </span>
          </p>
        )}
        {canApprove && (
          <ApproveAction
            agreement={agreement}
            busy={busy}
            onConfirm={() => runStaged({ kind: "approve" })}
          />
        )}

        {me.approvedCurrentVersion &&
          (agreement.state === "Draft" || agreement.state === "PendingApprovals") && (
            <div className="flex items-center gap-2 border border-line bg-canvas px-3 py-2.5 text-[12.5px] text-ink-secondary">
              <Clock className="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden />
              You approved version {agreement.currentVersion}. Waiting for{" "}
              {current.requiredApprovals - current.approvalCount} other
              {current.requiredApprovals - current.approvalCount === 1 ? "" : "s"} to
              approve.
            </div>
          )}

        {canConfirm && (
          <ConfirmCompletionAction
            agreement={agreement}
            busy={busy}
            onConfirm={() => runStaged({ kind: "confirm-completion" })}
          />
        )}

        {canResolve && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <ResolveAction
              agreement={agreement}
              busy={busy}
              resumeActive
              onConfirm={() => runStaged({ kind: "resolve-dispute", resumeActive: true })}
            />
            <ResolveAction
              agreement={agreement}
              busy={busy}
              resumeActive={false}
              onConfirm={() => runStaged({ kind: "resolve-dispute", resumeActive: false })}
            />
          </div>
        )}

        {canOpenDispute && (
          <OpenDisputeForm agreementKey={agreement.key} busy={busy} onReady={(r) => runStaged(r)} />
        )}

        {canAmend && (
          <AmendForm
            current={current}
            busy={busy}
            onReady={(quantity, price) => runStaged({ kind: "amend", quantity, unitPriceMicros: price })}
          />
        )}
      </div>

      {showWindow && connected && address && (
        <WindowStatusLine
          status={windowState.status}
          error={windowState.error}
          opening={windowState.opening}
          onOpen={() => void windowState.open()}
        />
      )}

      {tx && <div className="mt-4"><TransactionReceipt tx={tx} /></div>}
    </Panel>
  );
}

// ---------------------------------------------------------------------------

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

function readBackText(res: {
  stateAfter?: {
    state: string;
    version: number;
    approvalCount: number;
    completionConfirmations: number;
    actorApproved: boolean;
    actorConfirmed: boolean;
  };
}): string | null {
  if (!res.stateAfter) return null;
  const s = res.stateAfter;
  return `${s.state} · version ${s.version} · ${s.approvalCount}/3 approvals · ${s.completionConfirmations}/3 completion confirmations · you ${s.actorApproved ? "approved" : "have not approved"} / ${s.actorConfirmed ? "confirmed" : "have not confirmed"}`;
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
      className={["border bg-surface", accent ? "border-line-strong shadow-hard-sm" : "border-line"].join(" ")}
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

/** Review block shown inside the approval dialog: exact terms + parties. */
function TermsReviewBlock({ agreement }: { agreement: AgreementView }) {
  const current = agreement.versions[agreement.versions.length - 1];
  if (!current?.terms) return null;
  const t = current.terms;
  return (
    <div className="border border-line bg-canvas px-3.5 py-3">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
        You are approving exactly these terms · version {current.version}
      </p>
      <dl className="mt-2 space-y-1 text-[12.5px]">
        <div className="flex justify-between gap-3">
          <dt className="text-ink-secondary">Item</dt>
          <dd className="text-right font-medium text-ink">{t.product}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-ink-secondary">Quantity</dt>
          <dd className="font-mono font-medium text-ink">{t.quantity.toLocaleString("en-US")} units</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-ink-secondary">Unit price</dt>
          <dd className="font-mono font-medium text-ink">
            {formatMicros(t.unitPriceMicros)} {t.currency}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-ink-secondary">Total value</dt>
          <dd className="font-mono font-semibold text-ink">
            {formatMicros((BigInt(t.unitPriceMicros) * BigInt(t.quantity)).toString())}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-ink-secondary">Delivery deadline</dt>
          <dd className="font-mono text-ink">{t.deliveryDeadline}</dd>
        </div>
      </dl>
      <p className="mt-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
        Parties
      </p>
      <ul className="mt-1 space-y-0.5 text-[12px]">
        {agreement.participants.map((p) => (
          <li key={p.address} className="flex justify-between gap-2">
            <span className="text-ink-secondary">{p.displayName ?? titleCase(p.role)} · {titleCase(p.role)}</span>
            <span className="font-mono text-[11px] text-ink-faint">{short(p.address)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2.5 text-[11px] leading-relaxed text-ink-faint">
        Your approval is bound to this version&apos;s commitment and never carries
        over to a future amended version.
      </p>
    </div>
  );
}

function ApproveAction({
  agreement,
  busy,
  onConfirm,
}: {
  agreement: AgreementView;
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
        className="btn-hard flex w-full items-center justify-center gap-2 bg-ink px-4 py-2.5 text-[13.5px] font-medium text-white"
      >
        <PenLine className="h-4 w-4" strokeWidth={2} />
        Review &amp; approve version {agreement.currentVersion}
      </button>
      <ConfirmationDialog
        open={open}
        title={`Approve version ${agreement.currentVersion}`}
        description="Your ML-DSA-87 signature will be verified on-chain against your registered post-quantum key and recorded as your approval of this exact version."
        call={{
          function: "approve(agreementKey, version, signature)",
          args: [
            `agreementKey: ${agreement.key}`,
            `version: ${agreement.currentVersion}`,
            "signature: ML-DSA-87 (4627 B) over the version's commitment message",
          ],
        }}
        confirmLabel="Sign and broadcast"
        busy={busy}
        onCancel={() => setOpen(false)}
        onConfirm={() => {
          setOpen(false);
          onConfirm();
        }}
      >
        <TermsReviewBlock agreement={agreement} />
      </ConfirmationDialog>
    </>
  );
}

function ConfirmCompletionAction({
  agreement,
  busy,
  onConfirm,
}: {
  agreement: AgreementView;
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
        className="btn-hard flex w-full items-center justify-center gap-2 bg-ink px-4 py-2.5 text-[13.5px] font-medium text-white"
      >
        <CircleCheck className="h-4 w-4" strokeWidth={2} />
        Confirm completion of version {agreement.currentVersion}
      </button>
      <ConfirmationDialog
        open={open}
        title="Confirm completion"
        description={`Confirm that your obligations under version ${agreement.currentVersion} are fulfilled. Completion requires every participant's independent confirmation of THIS version; confirmations of earlier versions never count.`}
        call={{
          function: "confirmCompletion(agreementKey, signature)",
          args: [
            `agreementKey: ${agreement.key}`,
            "signature: ML-DSA-87 over the version's completion message",
          ],
        }}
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

function ResolveAction({
  agreement,
  busy,
  resumeActive,
  onConfirm,
}: {
  agreement: AgreementView;
  busy: boolean;
  resumeActive: boolean;
  onConfirm: () => void;
}) {
  const [open, setOpen] = useState(false);
  const resume = resumeActive;
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => setOpen(true)}
        className="btn-hard flex w-full items-center justify-center gap-2 bg-surface px-4 py-2.5 text-[13.5px] font-medium text-ink"
      >
        <Handshake className="h-4 w-4" strokeWidth={2} />
        {resume ? "Resume agreement" : "Authorise renegotiation"}
      </button>
      <ConfirmationDialog
        open={open}
        title={resume ? "Resolve dispute — resume" : "Resolve dispute — renegotiate"}
        description={
          resume
            ? "Unanimous resolution restoring the state the agreement was in before the dispute. Every participant signs the current dispute instance (nonce-bound)."
            : "Unanimous resolution choosing renegotiation. The agreement STAYS Disputed after this — the next step is an amendment that creates a new version requiring fresh approvals. Every participant signs the current dispute instance."
        }
        call={{
          function: "resolveDispute(agreementKey, resumeActive, signatures)",
          args: [
            `agreementKey: ${agreement.key}`,
            `resumeActive: ${resume}`,
            "signatures: 3 × ML-DSA-87 over the current dispute nonce, version and commitment",
          ],
        }}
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

/** Dispute context card shown while the agreement is Disputed. */
function DisputeCard({ agreement }: { agreement: AgreementView }) {
  const d = agreement.dispute!;
  return (
    <div className="mb-4 border border-danger/40 bg-danger-surface px-3 py-2.5">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-danger">
        Dispute open · instance #{d.nonce}
      </p>
      <dl className="mt-1.5 space-y-1 text-[12px]">
        <div className="flex justify-between gap-3">
          <dt className="text-ink-secondary">Reason (public on-chain)</dt>
          <dd className="text-right font-mono text-danger">{d.reason ?? "—"}</dd>
        </div>
        {d.category && (
          <div className="flex justify-between gap-3">
            <dt className="text-ink-secondary">Category (application record)</dt>
            <dd className="text-right text-ink">{d.category}</dd>
          </div>
        )}
        {d.evidenceNote && (
          <div className="flex justify-between gap-3">
            <dt className="text-ink-secondary">Evidence note (application record)</dt>
            <dd className="max-w-[60%] text-right text-ink">{d.evidenceNote}</dd>
          </div>
        )}
        {d.initiator && (
          <div className="flex justify-between gap-3">
            <dt className="text-ink-secondary">Initiator</dt>
            <dd className="font-mono text-[11px] text-ink">{short(d.initiator)}</dd>
          </div>
        )}
        <div className="flex justify-between gap-3">
          <dt className="text-ink-secondary">Current version</dt>
          <dd className="font-mono text-ink">v{agreement.currentVersion}</dd>
        </div>
      </dl>
      <p className="mt-2 text-[11.5px] leading-relaxed text-ink-secondary">
        The reason tag is stored publicly on the chain — it is not confidential.
        Resolution is unanimous and nonce-bound: every participant signs the
        current dispute instance, and each instance resolves at most once.
      </p>
    </div>
  );
}

/** Dispute form: category + reason tag + application-side evidence note. */
function OpenDisputeForm({
  agreementKey,
  busy,
  onReady,
}: {
  agreementKey: string;
  busy: boolean;
  onReady: (action: PendingAction) => void;
}) {
  const [category, setCategory] = useState("Delivery shortfall");
  const [reason, setReason] = useState("");
  const [evidenceNote, setEvidenceNote] = useState("");
  const [open, setOpen] = useState(false);
  const valid = reason.trim().length >= 3 && reason.length <= 64;
  const CATEGORIES = [
    "Delivery shortfall",
    "Quality defect",
    "Quantity mismatch",
    "Deadline breach",
    "Payment terms",
    "Other",
  ];
  return (
    <div className="border border-line px-3.5 py-3">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
        Report an issue / open dispute
      </p>
      <label htmlFor="dispute-category" className="mt-2 block text-[12px] text-ink-secondary">
        Category
      </label>
      <select
        id="dispute-category"
        value={category}
        onChange={(e) => setCategory(e.target.value)}
        className="mt-1 w-full border border-line bg-canvas px-2.5 py-2 text-[12.5px] text-ink focus:border-ink focus:outline-none"
      >
        {CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      <label htmlFor="dispute-reason" className="mt-2.5 block text-[12px] text-ink-secondary">
        Reason tag{" "}
        <span className="text-ink-faint">(1–64 ASCII characters — stored publicly on-chain)</span>
      </label>
      <input
        id="dispute-reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="e.g. delivery-confirmed-92-of-100"
        maxLength={64}
        className="mt-1 w-full border border-line bg-canvas px-2.5 py-2 font-mono text-[12.5px] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
      />
      <label htmlFor="dispute-evidence" className="mt-2.5 block text-[12px] text-ink-secondary">
        Evidence note{" "}
        <span className="text-ink-faint">(application-side only — never written to the chain)</span>
      </label>
      <input
        id="dispute-evidence"
        value={evidenceNote}
        onChange={(e) => setEvidenceNote(e.target.value)}
        placeholder="e.g. goods receipt note GRN-2214 (kept off-chain)"
        maxLength={200}
        className="mt-1 w-full border border-line bg-canvas px-2.5 py-2 text-[12.5px] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
      />
      <button
        type="button"
        disabled={!valid || busy}
        onClick={() => setOpen(true)}
        className="btn-hard mt-2.5 flex w-full items-center justify-center gap-2 bg-surface px-4 py-2.5 text-[13.5px] font-medium text-ink"
      >
        <AlertOctagon className="h-4 w-4" strokeWidth={2} />
        Open dispute
      </button>
      <ConfirmationDialog
        open={open}
        title="Open dispute"
        description="Opening a dispute pauses the lifecycle until every participant has resolved it unanimously. The reason tag becomes public on-chain data; the category and evidence note stay in this application."
        call={{
          function: "openDispute(agreementKey, reason)",
          args: [`agreementKey: ${agreementKey}`, `reason: "${reason.trim()}"`],
        }}
        confirmLabel="Sign and broadcast"
        busy={busy}
        onCancel={() => setOpen(false)}
        onConfirm={() => {
          setOpen(false);
          onReady({
            kind: "open-dispute",
            reason: reason.trim(),
            category,
            evidenceNote: evidenceNote.trim(),
          });
        }}
      />
    </div>
  );
}

/** Amendment form: prefilled from the current verified terms. */
function AmendForm({
  current,
  busy,
  onReady,
}: {
  current: AgreementView["versions"][number] | undefined;
  busy: boolean;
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
  const quantityChanged = terms ? q !== terms.quantity : true;
  const priceChanged = terms ? micros !== terms.unitPriceMicros : true;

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
            Quantity (units){quantityChanged && terms ? " · changed" : ""}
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
            Unit price ({terms?.currency ?? "USDC"}){priceChanged && terms ? " · changed" : ""}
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
      {valid && terms && (
        <div className="mt-2 space-y-0.5 font-mono text-[11.5px] text-ink-secondary">
          <p>
            Quantity: {terms.quantity.toLocaleString("en-US")} →{" "}
            <span className={quantityChanged ? "font-semibold text-ink" : ""}>
              {q.toLocaleString("en-US")}
            </span>
          </p>
          <p>
            Unit price: {formatMicros(terms.unitPriceMicros)} →{" "}
            <span className={priceChanged ? "font-semibold text-ink" : ""}>{formatMicros(micros)}</span>
          </p>
          <p>
            Total:{" "}
            <span className="font-semibold text-ink">
              {formatMicros((BigInt(micros) * BigInt(q)).toString())}
            </span>{" "}
            (was {formatMicros((BigInt(terms.unitPriceMicros) * BigInt(terms.quantity)).toString())})
          </p>
        </div>
      )}
      <button
        type="button"
        disabled={!valid || busy}
        onClick={() => setOpen(true)}
        className="btn-hard mt-2.5 flex w-full items-center justify-center gap-2 bg-surface px-4 py-2.5 text-[13.5px] font-medium text-ink"
      >
        <GitCommitHorizontal className="h-4 w-4" strokeWidth={2} />
        Propose amendment
      </button>
      <ConfirmationDialog
        open={open}
        title="Amend agreement"
        description={`Register version ${(current?.version ?? 1) + 1} with ${q.toLocaleString("en-US")} units at ${formatMicros(micros)} per unit. This creates a new commitment and returns the agreement to PendingApprovals — every participant must approve the new version.`}
        call={{
          function: "amendAgreement(agreementKey, newCommitment)",
          args: [
            "agreementKey: this agreement",
            `newCommitment: SHAKE-256(canonical terms v${(current?.version ?? 1) + 1})`,
          ],
        }}
        confirmLabel="Sign and broadcast"
        busy={busy}
        onCancel={() => setOpen(false)}
        onConfirm={() => {
          setOpen(false);
          onReady(q, micros);
        }}
      />
    </div>
  );
}

/** Live authorization-window status line with an open action when needed. */
function WindowStatusLine({
  status,
  error,
  opening,
  onOpen,
}: {
  status: { found: boolean; live: boolean; expiryHeight: string; maxTxs: string; maxValueUqor: string } | null;
  error: string | null;
  opening: boolean;
  onOpen: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  if (error && !status) {
    return (
      <p className="mt-3 border border-warning/40 bg-warning-surface px-3 py-2 text-[11.5px] text-warning">
        Window status unavailable: {error}
      </p>
    );
  }
  if (!status) return null;
  if (status.live) {
    return (
      <p className="mt-3 flex items-center gap-1.5 text-[11.5px] text-ink-secondary">
        <ShieldCheck className="h-3.5 w-3.5 text-accent-deep" strokeWidth={2} aria-hidden />
        EVM authorization window live · {status.maxTxs} txs ·{" "}
        {Number(status.maxValueUqor).toLocaleString("en-US")} uqor cap · expires at block{" "}
        <span className="font-mono">{status.expiryHeight}</span>
      </p>
    );
  }
  return (
    <div className="mt-3 border border-warning/40 bg-warning-surface px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-warning">
        <KeyRound className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
        No live EVM authorization window for this participant
      </p>
      <p className="mt-1 text-[11.5px] leading-relaxed text-ink-secondary">
        The chain admits transactions only inside a bounded, hybrid-signed
        window. Open one before signing — it is limited to this workspace&apos;s
        contracts, 24 transactions and a fixed spend cap.
      </p>
      {confirming ? (
        <p className="mt-2 text-[11.5px] text-ink-secondary">Opening window…</p>
      ) : (
        <button
          type="button"
          onClick={() => {
            setConfirming(true);
            onOpen();
          }}
          disabled={opening}
          className="btn-hard mt-2 bg-ink px-3 py-1.5 text-[12px] font-medium text-white"
        >
          {opening ? "Opening…" : "Open authorization window"}
        </button>
      )}
    </div>
  );
}
