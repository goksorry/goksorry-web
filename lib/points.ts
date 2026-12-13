// Inclusive lower bounds. Only the last tier starts at the round number itself.
export const POINT_GRADES = [
  { minimum: 0, title: "꼬마개미", color: "#c4cbd0" },
  { minimum: 101, title: "씨앗개미", color: "#c5dc8a" },
  { minimum: 1_001, title: "새싹개미", color: "#98da99" },
  { minimum: 2_001, title: "일개미", color: "#75cfa1" },
  { minimum: 5_001, title: "정찰개미", color: "#66d4be" },
  { minimum: 10_001, title: "탐험개미", color: "#70d9dc" },
  { minimum: 20_001, title: "길잡이개미", color: "#92d8fb" },
  { minimum: 50_001, title: "대장개미", color: "#8bbfff" },
  { minimum: 100_001, title: "왕개미", color: "#a6adff" },
  { minimum: 300_001, title: "슈퍼개미", color: "#bea6f9" },
  { minimum: 1_000_001, title: "고수개미", color: "#daafff" },
  { minimum: 3_000_001, title: "달인개미", color: "#e5a0e6" },
  { minimum: 10_000_001, title: "명인개미", color: "#f3a3cf" },
  { minimum: 30_000_001, title: "거장개미", color: "#fdadac" },
  { minimum: 100_000_001, title: "강철개미", color: "#aecadf" },
  { minimum: 300_000_001, title: "황금개미", color: "#edc76a" },
  { minimum: 1_000_000_001, title: "초인개미", color: "#ffad69" },
  { minimum: 2_000_000_001, title: "불사개미", color: "#ff907a" },
  { minimum: 5_000_000_001, title: "신화개미", color: "#ff95af" },
  { minimum: 10_000_000_000, title: "전설개미", color: "#ffe478" }
] as const;

export const POINT_REASONS = {
  signup: "가입 축하",
  updown_entry: "주가 업다운 참여",
  price_entry: "예상 주가 맞히기 참여",
  prediction_reward: "예측 성공 보상",
  cancellation_refund: "경기 취소 환불",
  relief: "빈손 구제"
} as const;

// PostgREST must cast all int8 fields to text before JSON reaches JavaScript.
export type PointTransaction = {
  id: string;
  kind: keyof typeof POINT_REASONS;
  amount: string;
  balance_after: string;
  created_at: string;
};
export type PointSummary = { balance: string; grade: number };
export type PointHistory = PointSummary & { transactions: PointTransaction[]; next_cursor: string | null };

export function pointProgress(balance: string) {
  const value = BigInt(balance);
  if (value < 0n) throw new RangeError("Negative point balance");
  const nextIndex = POINT_GRADES.findIndex(({ minimum }) => value < minimum);
  const grade = nextIndex === -1 ? POINT_GRADES.length : nextIndex;
  const current = POINT_GRADES[grade - 1];
  const next = POINT_GRADES[grade];
  const start = BigInt(current.minimum);
  return {
    grade,
    current,
    next,
    remaining: next ? BigInt(next.minimum) - value : 0n,
    percent: next ? Number(((value - start) * 100n) / (BigInt(next.minimum) - 1n - start)) : 100
  };
}

export const formatPoints = (value: string | bigint) => BigInt(value).toLocaleString("ko-KR");

export function compactPoints(value: string) {
  const amount = BigInt(value);
  for (const [unit, label] of [[10n ** 16n, "경"], [10n ** 12n, "조"], [10n ** 8n, "억"], [10n ** 4n, "만"]] as const) {
    if (amount >= unit) {
      const tenths = amount * 10n / unit;
      return `${formatPoints(tenths / 10n)}${tenths < 10_000n && tenths % 10n ? `.${tenths % 10n}` : ""}${label}`;
    }
  }
  return formatPoints(value);
}

export function pointRange(grade: number) {
  const { minimum } = POINT_GRADES[grade - 1];
  const next = POINT_GRADES[grade];
  if (!next) return `${compactPoints(String(minimum))}P 이상`;
  const start = minimum > 10000 ? `${compactPoints(String(minimum - 1))}P 초과` : formatPoints(String(minimum));
  const end = grade === POINT_GRADES.length - 1
    ? `${compactPoints(String(next.minimum))}P 미만`
    : `${compactPoints(String(next.minimum - 1))}P`;
  return `${start}~${end}`;
}
