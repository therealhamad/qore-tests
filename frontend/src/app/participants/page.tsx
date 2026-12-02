import { EmptyState } from "@/components/ui/States";

/** Placeholder — "Participants" ships in a later phase. */
export default function ParticipantsPage() {
  return (
    <main className="px-5 py-8 lg:px-8">
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
        Workspace
      </p>
      <h1 className="mt-0.5 text-[24px] font-semibold tracking-tight text-ink">
        Participants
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
