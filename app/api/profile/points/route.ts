import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { getRequestId, logApiError } from "@/lib/api-auth";
import { authOptions } from "@/lib/auth";
import { getCompletedProfileForUser } from "@/lib/auth-server";
import { arePointsEnabled } from "@/lib/env";
import { readPointAccount } from "@/lib/points-server";

export const dynamic = "force-dynamic";

const json = (value: unknown, status = 200) => NextResponse.json(value, {
  status,
  headers: { "Cache-Control": "private, no-store", Vary: "Cookie" }
});

export async function GET(request: Request) {
  if (!arePointsEnabled()) return json({ error: "사용할 수 없는 기능입니다." }, 404);
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || !session.user.email) return json({ error: "로그인이 필요합니다." }, 401);
  const profile = await getCompletedProfileForUser({
    id: session.user.id, email: session.user.email, google_sub: session.user.google_sub ?? null
  });
  if (!profile) return json({ error: "가입을 먼저 완료해 주세요." }, 403);

  const params = new URL(request.url).searchParams;
  const before = params.get("before");
  if (before !== null && (!/^[1-9]\d{0,18}$/.test(before) || BigInt(before) > 9223372036854775807n)) {
    return json({ error: "올바르지 않은 내역 위치입니다." }, 400);
  }

  try {
    const account = await readPointAccount(profile.id, params.get("summary") === "1", before);
    if (account) return json(account);
  } catch (error) {
    logApiError("point account lookup failed", getRequestId(request), error);
  }
  return json({ error: "포인트를 불러오지 못했습니다." }, 503);
}
