import Link from "next/link";
import { ArrowRight } from "lucide-react";

/**
 * Overview placeholder — the workspace lands here in a later phase. For now it
 * routes straight to the live agreement workspace.
 */
export default function OverviewPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-20">
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
        Workspace
      </p>
      <h1 className="mt-1 text-[32px] font-semibold tracking-tight text-ink">
        Coordination Workspace
      </h1>
      <p className="mt-3 max-w-xl text-[14px] leading-relaxed text-ink-secondary">
        Multi-party commercial coordination on QoreChain Diana. This phase ships
        the application shell and the Agreement Details workspace.
      </p>
      <Link
        href="/agreements/1"
        className="btn-hard mt-8 inline-flex items-center gap-2 bg-ink px-5 py-3 text-[14px] font-medium text-white"
      >
        Open agreement QC-POC-001
        <ArrowRight className="h-4 w-4" strokeWidth={2} />
      </Link>
    </main>
  );
}
