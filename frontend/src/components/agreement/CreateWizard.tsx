"use client";

import { Select } from "@/components/ui/Select";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CircleCheck,
  FilePlus2,
  Loader2,
  ShieldCheck,
  Users,
  FileText,
  ClipboardCheck,
  KeyRound,
} from "lucide-react";
import { AppHeader } from "@/components/shell/AppHeader";
import { useIdentity } from "@/lib/client/identity";
import { createAgreement, fetchIdentities, type IdentityOption } from "@/lib/client/api";
import { formatMicros } from "@/lib/format";
import type { ActionResult } from "@/lib/types";

const STEPS = [
  { n: 1, label: "Agreement details", icon: FileText },
  { n: 2, label: "Participants & roles", icon: Users },
  { n: 3, label: "Commercial terms", icon: ClipboardCheck },
  { n: 4, label: "Review & create", icon: ShieldCheck },
];

const CATEGORIES = ["Procurement", "Services", "Logistics", "Manufacturing", "Consulting", "Other"];

interface ParticipantSlot {
  address: string;
  role: string;
  displayName: string;
}

interface TermsForm {
  product: string;
  quantity: string;
  unitPrice: string;
  currency: string;
  deliveryDeadline: string;
  conditions: string;
}

const emptyTerms: TermsForm = {
  product: "",
  quantity: "",
  unitPrice: "",
  currency: "USDC",
  deliveryDeadline: "",
  conditions: "",
};

export function CreateAgreementScreen() {
  return (
    <>
      <AppHeader crumbs={[{ label: "Agreements", href: "/agreements" }, { label: "New agreement" }]} />
      <CreateWizard />
    </>
  );
}

function CreateWizard() {
  const router = useRouter();
  const { connected, address, identities, loading: identitiesLoading } = useIdentity();
  const [step, setStep] = useState(1);

  const [title, setTitle] = useState("");
  const [reference, setReference] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [description, setDescription] = useState("");

  const [slots, setSlots] = useState<ParticipantSlot[]>([
    { address: "", role: "", displayName: "" },
    { address: "", role: "", displayName: "" },
    { address: "", role: "", displayName: "" },
  ]);

  const [terms, setTerms] = useState<TermsForm>(emptyTerms);

  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Pre-fill slot 0 with the connected identity once identities load.
  useEffect(() => {
    if (address && slots[0].address === "") {
      setSlots((s) => [
        { ...s[0], address },
        s[1],
        s[2],
      ]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, identitiesLoading]);

  const distinct = useMemo(() => {
    const set = new Set(slots.map((s) => s.address.toLowerCase()).filter(Boolean));
    return set.size === slots.filter((s) => s.address).length;
  }, [slots]);

  const step1Valid = title.trim().length >= 3 && reference.trim().length >= 3;
  const step2Valid =
    slots.every((s) => s.address && s.role.trim().length >= 2) &&
    distinct &&
    (!address || slots.some((s) => s.address.toLowerCase() === address.toLowerCase()));
  const step3Valid =
    terms.product.trim().length >= 1 &&
    /^\d+$/.test(terms.quantity) &&
    parseInt(terms.quantity, 10) > 0 &&
    /^\d+(\.\d{1,6})?$/.test(terms.unitPrice) &&
    parseFloat(terms.unitPrice) > 0 &&
    /^[A-Za-z]{3,6}$/.test(terms.currency) &&
    /^\d{4}-\d{2}-\d{2}$/.test(terms.deliveryDeadline);

  const totalMicros =
    step3Valid
      ? BigInt(Math.round(parseFloat(terms.unitPrice) * 1_000_000)) * BigInt(terms.quantity)
      : null;

  async function submit() {
    if (!address) return;
    setSubmitting(true);
    setError(null);
    setResult(null);
    const res = await createAgreement({
      actor: address,
      title: title.trim(),
      reference: reference.trim(),
      category: category,
      description: description.trim(),
      participants: slots.map((s) => ({
        address: s.address,
        role: s.role.trim(),
        displayName: s.displayName.trim() || undefined,
      })),
      terms: {
        product: terms.product.trim(),
        quantity: parseInt(terms.quantity, 10),
        unitPrice: terms.unitPrice.trim(),
        currency: terms.currency.trim().toUpperCase(),
        deliveryDeadline: terms.deliveryDeadline.trim(),
        conditions: terms.conditions.trim(),
      },
    });
    setSubmitting(false);
    if (res.ok && res.agreementKey) {
      setResult(res);
      const key = res.agreementKey;
      setTimeout(() => router.push(`/app/agreements/${key}`), 1600);
    } else {
      setError(res.error ?? "Agreement creation failed.");
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-5 py-8 lg:px-8">
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
        Workspace
      </p>
      <h1 className="mt-0.5 text-[24px] font-semibold tracking-tight text-ink">
        New agreement
      </h1>

      {/* Step indicator */}
      <ol className="mt-6 flex flex-wrap items-center gap-2" aria-label="Creation steps">
        {STEPS.map((s, i) => {
          const Icon = s.icon;
          const active = step === s.n;
          const done = step > s.n;
          return (
            <li key={s.n} className="flex items-center gap-2">
              {i > 0 && <span className="h-px w-4 bg-line" aria-hidden />}
              <span
                className={[
                  "flex items-center gap-1.5 border px-2.5 py-1.5 text-[12px] font-medium",
                  active
                    ? "border-line-strong bg-ink text-white"
                    : done
                      ? "border-accent-deep bg-accent text-ink"
                      : "border-line bg-surface text-ink-secondary",
                ].join(" ")}
                aria-current={active ? "step" : undefined}
              >
                {done ? (
                  <CircleCheck className="h-3.5 w-3.5" strokeWidth={2.4} aria-hidden />
                ) : (
                  <Icon className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                )}
                {s.label}
              </span>
            </li>
          );
        })}
      </ol>

      <div className="mt-6 border border-line bg-surface">
        {step === 1 && (
          <StepShell title="Agreement details" hint="These fields are application-side business context. The on-chain record carries the reference and a commitment of the terms.">
            <Field label="Agreement title" required>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                placeholder="e.g. Component A supply agreement"
                className="input"
              />
            </Field>
            <Field label="Business reference" required hint="Distinct from the on-chain agreement key, which is assigned by the registry.">
              <input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                maxLength={64}
                placeholder="e.g. QC-POC-002"
                className="input font-mono"
              />
            </Field>
            <Field label="Category">
              <Select
                label="Agreement category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                options={CATEGORIES.map((c) => ({ value: c, label: c }))}
              />
            </Field>
            <Field label="Description / purpose">
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                maxLength={500}
                placeholder="What this agreement coordinates (application-side context)"
                className="input resize-none"
              />
            </Field>
          </StepShell>
        )}

        {step === 2 && (
          <StepShell
            title="Participants & roles"
            hint="The deployed contract requires exactly three distinct participant addresses, and the creating participant must be one of them. Role labels are application-side; the three commitment slots are fixed by the canonical terms format."
          >
            {!connected && (
              <p className="border border-warning/40 bg-warning-surface px-3 py-2 text-[12.5px] text-warning">
                Connect a participant identity first — the creator signs the
                creation transaction and must be one of the parties.
              </p>
            )}
            {slots.map((slot, i) => (
              <div key={i} className="border border-line px-3.5 py-3">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                    Party {i + 1}
                    {address && slot.address.toLowerCase() === address.toLowerCase() && (
                      <span className="ml-2 border border-line-strong bg-accent px-1.5 py-px text-[9.5px] font-bold uppercase tracking-wider text-ink">
                        You · creator
                      </span>
                    )}
                  </p>
                </div>
                <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Field label="Participant" required>
                    <select
                      value={slot.address}
                      onChange={(e) =>
                        setSlots((s) => s.map((x, j) => (j === i ? { ...x, address: e.target.value } : x)))
                      }
                      className="input"
                    >
                      <option value="">Select participant…</option>
                      {identities.map((identity: IdentityOption) => (
                        <option key={identity.address} value={identity.address}>
                          {identity.displayName ?? identity.role} · {identity.address.slice(0, 10)}…
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Role in this agreement" required>
                    <input
                      value={slot.role}
                      onChange={(e) =>
                        setSlots((s) => s.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))
                      }
                      maxLength={40}
                      placeholder="e.g. Buyer, Supplier, Inspector…"
                      className="input"
                    />
                  </Field>
                </div>
                <Field label="Organisation display name">
                  <input
                    value={slot.displayName}
                    onChange={(e) =>
                      setSlots((s) => s.map((x, j) => (j === i ? { ...x, displayName: e.target.value } : x)))
                    }
                    maxLength={60}
                    placeholder="Optional — shown instead of the role"
                    className="input"
                  />
                </Field>
                <PqcStatusLine address={slot.address} identities={identities} />
              </div>
            ))}
            {!distinct && slots.every((s) => s.address) && (
              <p className="border border-danger/40 bg-danger-surface px-3 py-2 text-[12.5px] text-danger">
                Participants must be three distinct addresses (contract rule).
              </p>
            )}
          </StepShell>
        )}

        {step === 3 && (
          <StepShell
            title="Commercial terms"
            hint="These fields are canonicalized and committed on-chain as a SHAKE-256 hash. The terms themselves stay off-chain; the commitment is what every approval signature binds to."
          >
            <Field label="Item or service description" required>
              <input
                value={terms.product}
                onChange={(e) => setTerms({ ...terms, product: e.target.value })}
                maxLength={120}
                placeholder="e.g. Component A"
                className="input"
              />
            </Field>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <Field label="Quantity (units)" required>
                <input
                  type="number"
                  min={1}
                  value={terms.quantity}
                  onChange={(e) => setTerms({ ...terms, quantity: e.target.value })}
                  className="input font-mono"
                />
              </Field>
              <Field label="Unit price" required>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={terms.unitPrice}
                  onChange={(e) => setTerms({ ...terms, unitPrice: e.target.value })}
                  className="input font-mono"
                />
              </Field>
              <Field label="Currency" required>
                <input
                  value={terms.currency}
                  onChange={(e) => setTerms({ ...terms, currency: e.target.value })}
                  maxLength={6}
                  className="input font-mono uppercase"
                />
              </Field>
            </div>
            <Field label="Delivery / completion deadline" required>
              <input
                type="date"
                value={terms.deliveryDeadline}
                onChange={(e) => setTerms({ ...terms, deliveryDeadline: e.target.value })}
                className="input font-mono"
              />
            </Field>
            <Field label="Conditions">
              <input
                value={terms.conditions}
                onChange={(e) => setTerms({ ...terms, conditions: e.target.value })}
                maxLength={200}
                placeholder="e.g. Buyer must confirm receipt."
                className="input"
              />
            </Field>
            {totalMicros != null && (
              <p className="border border-line bg-canvas px-3 py-2 font-mono text-[12.5px] text-ink">
                Committed total: {formatMicros(totalMicros.toString())} {terms.currency.toUpperCase()}
              </p>
            )}
          </StepShell>
        )}

        {step === 4 && (
          <StepShell title="Review & create" hint="Check everything before signing. Creation records the commitment; approvals are collected separately from each participant.">
            <ReviewSection title="Agreement">
              <ReviewRow label="Title" value={title} />
              <ReviewRow label="Reference" value={reference} mono />
              <ReviewRow label="Category" value={category} />
              {description && <ReviewRow label="Description" value={description} />}
            </ReviewSection>
            <ReviewSection title="Participants (contract requires exactly three)">
              {slots.map((s, i) => {
                const identity = identities.find((x) => x.address === s.address);
                const pqcOk = identity?.pqc?.registered && identity.pqc.possessionProven;
                return (
                  <ReviewRow
                    key={i}
                    label={s.role || `Party ${i + 1}`}
                    value={`${s.displayName || identity?.displayName || identity?.role || "—"} · ${s.address}`}
                    mono
                    badge={
                      pqcOk ? { text: "PQC ready", cls: "border-accent-deep bg-accent/50 text-ink" } : { text: "PQC unverified", cls: "border-warning/40 bg-warning-surface text-warning" }
                    }
                  />
                );
              })}
            </ReviewSection>
            <ReviewSection title="Commercial terms (committed via SHAKE-256)">
              <ReviewRow label="Item" value={terms.product} />
              <ReviewRow label="Quantity" value={`${terms.quantity} units`} mono />
              <ReviewRow label="Unit price" value={`${terms.unitPrice} ${terms.currency.toUpperCase()}`} mono />
              <ReviewRow label="Total value" value={totalMicros ? formatMicros(totalMicros.toString()) : "—"} mono />
              <ReviewRow label="Deadline" value={terms.deliveryDeadline} mono />
              {terms.conditions && <ReviewRow label="Conditions" value={terms.conditions} />}
            </ReviewSection>
            <div className="border border-line bg-canvas px-3.5 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                What happens on submission
              </p>
              <ol className="mt-1.5 space-y-1 text-[12px] text-ink-secondary">
                <li>1. Terms are canonicalized and hashed (SHAKE-256) into a commitment.</li>
                <li>2. The creation transaction is signed with your participant key and broadcast.</li>
                <li>3. The registry assigns the agreement key and stores the commitment.</li>
                <li>4. The application reads the agreement back and verifies the commitment.</li>
                <li>5. The agreement starts in Draft — all {slots.filter((s) => s.address).length} participants must approve before it becomes Active.</li>
              </ol>
            </div>

            {error && (
              <p className="border border-danger/40 bg-danger-surface px-3 py-2.5 text-[12.5px] leading-relaxed text-danger" role="alert">
                {error}
              </p>
            )}

            {result?.ok && result.agreementKey && (
              <div className="border border-accent-deep bg-accent/40 px-3.5 py-3">
                <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                  <CircleCheck className="h-4 w-4" strokeWidth={2.4} />
                  Agreement #{result.agreementKey} created — opening…
                </p>
                {result.txHash && (
                  <p className="mt-1 break-all font-mono text-[10.5px] text-ink-secondary">
                    tx {result.txHash}
                  </p>
                )}
              </div>
            )}
          </StepShell>
        )}

        {/* Footer navigation */}
        <div className="flex items-center justify-between border-t border-line bg-canvas px-4 py-3.5">
          <button
            type="button"
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            disabled={step === 1 || submitting}
            className="flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:border-ink disabled:opacity-40"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2} />
            Back
          </button>
          {step < 4 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s + 1)}
              disabled={
                (step === 1 && !step1Valid) ||
                (step === 2 && !step2Valid) ||
                (step === 3 && !step3Valid)
              }
              className="btn-hard flex items-center gap-1.5 bg-ink px-4 py-2 text-[13px] font-medium text-white"
            >
              Continue
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void submit()}
              disabled={submitting || !connected || !address || Boolean(result?.ok)}
              className="btn-hard flex items-center gap-2 bg-ink px-4 py-2 text-[13px] font-medium text-white"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} />
                  Creating on QoreChain Diana…
                </>
              ) : (
                <>
                  <FilePlus2 className="h-4 w-4" strokeWidth={2} />
                  Sign &amp; create agreement
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Submission stage legend — shown while the transaction is in flight */}
      {submitting && (
        <div className="mt-4 border border-line bg-surface px-4 py-3" aria-live="polite">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
            Submission stages
          </p>
          <ol className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-secondary">
            <li className="flex items-center gap-1.5">
              <Loader2 className="h-3 w-3 animate-spin" strokeWidth={2} aria-hidden />
              Preparing · generating commitment · awaiting transaction · confirming on-chain
            </li>
          </ol>
        </div>
      )}
    </main>
  );
}

function StepShell({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-4 px-4 py-5 sm:px-5">
      <div>
        <h2 className="text-[16px] font-semibold tracking-tight text-ink">{title}</h2>
        <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-ink-secondary">{hint}</p>
      </div>
      {children}
    </div>
  );
}

function Field({
  label,
  required,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-[12px] text-ink-secondary">
        {label}
        {required && <span className="ml-1 text-danger">*</span>}
      </span>
      {hint && <span className="mt-0.5 block text-[11px] leading-snug text-ink-faint">{hint}</span>}
      <span className="mt-1 block">{children}</span>
    </label>
  );
}

function ReviewSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border border-line">
      <p className="border-b border-line bg-canvas px-3.5 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
        {title}
      </p>
      <dl className="divide-y divide-line">{children}</dl>
    </div>
  );
}

function ReviewRow({
  label,
  value,
  mono,
  badge,
}: {
  label: string;
  value: string;
  mono?: boolean;
  badge?: { text: string; cls: string };
}) {
  return (
    <div className="flex items-start justify-between gap-3 px-3.5 py-2">
      <dt className="shrink-0 text-[12px] text-ink-secondary">{label}</dt>
      <dd className="flex items-center gap-2 text-right">
        {badge && (
          <span className={["border px-1.5 py-px text-[9.5px] font-semibold uppercase tracking-wider", badge.cls].join(" ")}>
            {badge.text}
          </span>
        )}
        <span className={["min-w-0 break-all text-[12.5px] text-ink", mono ? "font-mono" : "font-medium"].join(" ")}>
          {value}
        </span>
      </dd>
    </div>
  );
}

function PqcStatusLine({
  address,
  identities,
}: {
  address: string;
  identities: IdentityOption[];
}) {
  const identity = identities.find((x) => x.address === address);
  if (!identity) return null;
  const pqcOk = identity.pqc?.registered && identity.pqc.possessionProven;
  return (
    <p className="mt-1 flex items-center gap-1.5 text-[11.5px] text-ink-secondary">
      <KeyRound className="h-3.5 w-3.5 text-ink-faint" strokeWidth={1.8} aria-hidden />
      {pqcOk
        ? "ML-DSA key registered on-chain · proof of possession verified"
        : identity.pqc?.registered
          ? "Key registered but possession not proven"
          : "No registered PQC key — this participant cannot sign approvals"}
    </p>
  );
}
