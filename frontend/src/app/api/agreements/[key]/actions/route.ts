import { NextResponse } from "next/server";
import { performAction, type ActionRequest } from "@/lib/server/actions";

export const dynamic = "force-dynamic";

const ALLOWED: ActionRequest["kind"][] = [
  "approve",
  "open-dispute",
  "resolve-dispute",
  "amend",
  "confirm-completion",
];

/**
 * Executes an agreement action. The full lifecycle (review → sign → pending →
 * confirmed → readback, or error) is driven by the client around this call;
 * this endpoint performs the actual signing and broadcast and returns the
 * transaction hash plus the post-transaction state read-back.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key } = await params;
  if (!/^\d+$/.test(key)) {
    return NextResponse.json({ error: "invalid agreement key" }, { status: 400 });
  }
  let body: Partial<ActionRequest>;
  try {
    body = (await request.json()) as Partial<ActionRequest>;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  if (!body.kind || !ALLOWED.includes(body.kind)) {
    return NextResponse.json({ error: "unknown action kind" }, { status: 400 });
  }
  if (!body.actor || !/^0x[0-9a-fA-F]{40}$/.test(body.actor)) {
    return NextResponse.json({ error: "missing or invalid actor" }, { status: 400 });
  }
  const result = await performAction({ ...body, agreementKey: key } as ActionRequest);
  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}
