import { NextResponse } from "next/server";
import { getAgreementView, AgreementNotFound } from "@/lib/server/agreement";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key } = await params;
  const connected =
    new URL(request.url).searchParams.get("connected") ?? null;
  if (!/^\d+$/.test(key)) {
    return NextResponse.json({ error: "invalid agreement key" }, { status: 400 });
  }
  try {
    const agreement = await getAgreementView(BigInt(key), connected);
    return NextResponse.json({ agreement });
  } catch (err) {
    if (err instanceof AgreementNotFound) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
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
