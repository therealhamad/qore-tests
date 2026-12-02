/**
 * Agreement creation.
 *
 * POST /api/agreements
 *   Validates the request against the ACTUAL contract constraints (exactly
 *   three distinct participants, creator among them), canonicalizes the terms,
 *   generates the SHAKE-256 commitment, submits createAgreement through the
 *   existing signing/broadcasting path, waits for the receipt, reads the new
 *   agreement back from the registry, verifies the commitment and persists the
 *   application-side terms record.
 *
 * The identity is resolved server-side against the demo keystore; the address
 * supplied by the client is only used to select which configured demo
 * participant is acting.
 */
import { NextResponse } from "next/server";
import { performAction, type CreateAgreementInput } from "@/lib/server/actions";
import { getAgreementSummaries } from "@/lib/server/agreement";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Workspace agreement registry: every agreement known to the deployed
 * registry (enumerated via nextAgreementId), as bounded summaries with
 * provenance-labeled events and — when a participant is connected —
 * viewer-specific approval/confirmation flags.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const viewer = url.searchParams.get("participant");
  const viewerAddress =
    viewer && /^0x[0-9a-fA-F]{40}$/.test(viewer) ? viewer : null;
  try {
    const agreements = await getAgreementSummaries(viewerAddress);
    return NextResponse.json({ agreements });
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

export async function POST(request: Request) {
  let body: Partial<CreateAgreementInput>;
  try {
    body = (await request.json()) as Partial<CreateAgreementInput>;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  if (!body.actor || !/^0x[0-9a-fA-F]{40}$/.test(body.actor)) {
    return NextResponse.json({ error: "missing or invalid actor" }, { status: 400 });
  }
  if (!Array.isArray(body.participants) || !body.terms) {
    return NextResponse.json({ error: "participants and terms are required" }, { status: 400 });
  }
  const result = await performAction({
    kind: "create",
    actor: body.actor,
    create: body as CreateAgreementInput,
  });
  return NextResponse.json(result, { status: result.ok ? 201 : 422 });
}
