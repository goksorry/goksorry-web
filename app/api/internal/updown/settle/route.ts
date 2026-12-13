import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getRequestId, logApiError } from "@/lib/api-auth";
import { getCronSecret } from "@/lib/env";
import { settleDueUpdownRounds } from "@/lib/updown-server";

export const dynamic = "force-dynamic";

// Called by Vercel Cron (vercel.json) with `Authorization: Bearer $CRON_SECRET`.
export async function GET(request: Request) {
  const secret = Buffer.from(`Bearer ${getCronSecret()}`);
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  if (!getCronSecret() || given.length !== secret.length || !timingSafeEqual(given, secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json({ settled: await settleDueUpdownRounds(true) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logApiError("updown settlement failed", getRequestId(request), error);
    return NextResponse.json({ error: "settlement failed" }, { status: 503 });
  }
}
