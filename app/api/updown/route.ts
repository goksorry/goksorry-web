import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { getRequestId, logApiError, requireSameOriginMutation } from "@/lib/api-auth";
import { authOptions } from "@/lib/auth";
import { getCompletedProfileForUser } from "@/lib/auth-server";
import {
  claimPointRelief, placeUpdownEntry, readUpdownState, settleDueUpdownRounds, type UpdownActionError
} from "@/lib/updown-server";

export const dynamic = "force-dynamic";

const json = (value: unknown, status = 200) => NextResponse.json(value, {
  status,
  headers: { "Cache-Control": "private, no-store", Vary: "Cookie" }
});

const ACTION_MESSAGES: Record<UpdownActionError, [status: number, message: string]> = {
  closed: [409, "이 회차는 마감됐어요."],
  duplicate: [409, "이미 참여한 회차예요."],
  limit: [400, "걸 수 있는 포인트 범위를 벗어났어요."],
  relief_balance: [409, "잔액이 100P 미만일 때만 받을 수 있어요."],
  relief_claimed: [409, "오늘은 이미 받았어요."],
  account: [503, "포인트 계좌를 찾지 못했습니다."]
};

async function memberId() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || !session.user.email) return json({ error: "로그인이 필요합니다." }, 401);
  const profile = await getCompletedProfileForUser({
    id: session.user.id, email: session.user.email, google_sub: session.user.google_sub ?? null
  });
  return profile ? profile.id : json({ error: "가입을 먼저 완료해 주세요." }, 403);
}

async function state(profileId: string, request: Request) {
  try {
    const value = await readUpdownState(profileId);
    if (value) return json(value);
  } catch (error) {
    logApiError("updown state lookup failed", getRequestId(request), error);
  }
  return json({ error: "업다운을 불러오지 못했습니다." }, 503);
}

export async function GET(request: Request) {
  const member = await memberId();
  if (typeof member !== "string") return member;
  // Results stay current even when the scheduled job is late.
  await settleDueUpdownRounds().catch((error) => logApiError("updown settlement failed", getRequestId(request), error));
  return state(member, request);
}

// Body: { action: "relief" } or { round_id, side, stake }. The server decides
// every amount except the stake, which the database limits.
export async function POST(request: Request) {
  const requestId = getRequestId(request);
  const blocked = requireSameOriginMutation(request, requestId);
  if (blocked) return blocked;
  const member = await memberId();
  if (typeof member !== "string") return member;

  const body: unknown = await request.json().catch(() => null);
  const input = body !== null && typeof body === "object" ? body as Record<string, unknown> : {};
  try {
    let failure: UpdownActionError | null;
    if (input.action === "relief") {
      failure = await claimPointRelief(member);
    } else {
      const { round_id: roundId, side, stake } = input;
      if (typeof roundId !== "string" || !/^[1-9]\d{0,17}$/.test(roundId) || (side !== "up" && side !== "down")
          || typeof stake !== "string" || !/^[1-9]\d{0,17}$/.test(stake)) {
        return json({ error: "올바르지 않은 참여 요청입니다." }, 400);
      }
      failure = await placeUpdownEntry(member, roundId, side, stake);
    }
    if (failure) {
      const [status, error] = ACTION_MESSAGES[failure];
      return json({ error }, status);
    }
  } catch (error) {
    logApiError("updown action failed", requestId, error);
    return json({ error: "요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요." }, 503);
  }
  return state(member, request);
}
