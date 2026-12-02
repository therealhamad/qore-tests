import { NextResponse } from "next/server";
import { getParticipantsDirectory } from "@/lib/server/participants";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Participant directory: configured identities with live PqcVerifier status,
 * per-agreement roles and their recorded approvals/confirmations. No secrets.
 */
export async function GET() {
  try {
    const participants = await getParticipantsDirectory();
    return NextResponse.json({ participants });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Chain read failed: ${err.message}`
            : "Chain read failed",
      },
      { status: 502 },
    );
  }
}
