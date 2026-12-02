import { EmptyState } from "@/components/ui/States";

/** Placeholder — "Network & Security" ships in a later phase. */
export default function NetworkPage() {
  return (
    <main className="px-5 py-8 lg:px-8">
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
        System
      </p>
      <h1 className="mt-0.5 text-[24px] font-semibold tracking-tight text-ink">
        Network &amp; Security
      </h1>
      <div className="mt-6 max-w-2xl">
        <EmptyState
          title="Not built in this phase"
          message="This area of the workspace ships in a later phase. The Agreement Details experience is fully live."
        />
      </div>
    </main>
  );
}
