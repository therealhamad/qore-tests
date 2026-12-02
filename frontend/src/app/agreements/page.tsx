import Link from "next/link";
import { FileSignature, ArrowRight, Plus } from "lucide-react";

/**
 * Agreements index. The registry exposes agreements by numeric key; the
 * executed POC scenario is agreement key 1.
 */
export default function AgreementsPage() {
  return (
    <main className="px-5 py-8 lg:px-8">
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
        Workspace
      </p>
      <h1 className="mt-0.5 text-[24px] font-semibold tracking-tight text-ink">
        Agreements
      </h1>

      <div className="mt-4">
        <Link
          href="/agreements/new"
          className="btn-hard inline-flex items-center gap-2 bg-ink px-4 py-2 text-[13px] font-medium text-white"
        >
          <Plus className="h-4 w-4" strokeWidth={2} />
          New agreement
        </Link>
      </div>

      <div className="mt-6 max-w-2xl border border-line bg-surface">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <span className="flex h-8 w-8 items-center justify-center border border-line bg-canvas">
            <FileSignature className="h-4 w-4 text-ink-secondary" strokeWidth={1.8} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold tracking-tight text-ink">
              Component A supply agreement
            </p>
            <p className="font-mono text-[11.5px] text-ink-secondary">
              QC-POC-001 · agreement key #1 · qorechain-diana
            </p>
          </div>
          <Link
            href="/agreements/1"
            className="btn-hard flex items-center gap-1.5 bg-ink px-3 py-1.5 text-[12.5px] font-medium text-white"
          >
            Open
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
          </Link>
        </div>
        <p className="px-4 py-3 text-[12px] text-ink-secondary">
          The agreement list is derived from registry events in a later phase;
          the executed POC scenario is available now.
        </p>
      </div>
    </main>
  );
}
