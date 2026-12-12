import { sampleQuality } from "./sample-quality";
import { THEATER_SECONDS, theaterTime, type TheaterSlot } from "./world-theater";
import type { EmoteLoop } from "./world-crowd";

export type TheaterPart = "bearish" | "bullish";
export type TheaterLine = { id: number; side: TheaterPart; text: string; gesture: EmoteLoop; accent: boolean; highlight?: boolean };
export type TheaterMark = { slot: number; label: string; value: string; side?: TheaterPart };
export const THEATER_ACTS = 6;
export const LINE_SECONDS = THEATER_SECONDS / (THEATER_ACTS * 2);

// The slider always spans midnight to midnight. Playback spends its 30 seconds inside the recorded span,
// including the final bucket, so an unfinished day doesn't end with an empty stage.
export function theaterProgram(slots: TheaterSlot[]) {
  const duration = THEATER_SECONDS / Math.max(1, slots.length);
  let first = -1, last = -1, high = -1, low = -1, change = 0, swing = -1;
  const ratios = slots.map(({ frame, corrected }) => {
    if (!frame || corrected || sampleQuality(frame.overall).limited) return null;
    return frame.overall.hope_ratio;
  });
  slots.forEach((slot, i) => {
    if (!slot.frame || slot.corrected) return;
    if (first === -1) first = i;
    last = i;
    const ratio = ratios[i];
    if (ratio === null) return;
    if (high < 0 || ratio > ratios[high]!) high = i;
    if (low < 0 || ratio < ratios[low]!) low = i;
    const prior = ratios[i - 6];
    if (prior != null && Math.abs(ratio - prior) > Math.abs(change)) {
      swing = i;
      change = ratio - prior;
    }
  });
  const marks: TheaterMark[] = [];
  if (high !== low) {
    marks.push({ slot: low, label: "공포 최고", value: `${((1 - ratios[low]!) * 100).toFixed(1)}%`, side: "bearish" });
    marks.push({ slot: high, label: "희망 최고", value: `${(ratios[high]! * 100).toFixed(1)}%`, side: "bullish" });
  }
  if (swing >= 0 && Math.abs(change) >= .001 && swing !== high && swing !== low) {
    marks.push({ slot: swing, label: "1시간 최대 변화", value: `희망 ${change > 0 ? "+" : ""}${(change * 100).toFixed(1)}%p` });
  }
  if (last >= 0 && marks.length < 3) marks.push({ slot: last, label: "마지막 기록", value: theaterTime(slots[last]) });

  const start = Math.max(0, first) * duration;
  const end = last < 0 || last === slots.length - 1 ? THEATER_SECONDS : (last + .5) * duration;
  const rate = (end - start) / THEATER_SECONDS;
  const lines = theaterScript(ratios, Math.max(0, first), (end - start) / duration);
  // Only compare two actual readings, both with enough directional posts.
  const shifts = ratios.map((ratio, i) => {
    const prior = ratios[i - 6];
    if (ratio == null || prior == null) return null;
    const delta = Math.round((ratio - prior) * 1000) / 10;
    return `1시간 전보다 희망 ${delta > 0 ? "+" : ""}${delta.toFixed(1)}%p`;
  });
  return { start, end, rate, marks, lines, shifts };
}

// Six short exchanges. The opener of each act is chosen once, from an actual record at the act boundary
// and the change since the preceding act. Dialogue is fictional, never quoted from the feed.
type Exchange = [string, string];
const FEAR: Exchange[] = [
  ["비밀번호 또 틀렸어.", "일부러지? 잔고 보기 싫어서."],
  ["나 오늘부터 장기 투자야.", "아까는 단타라며!"],
  ["또 지하실이야?", "여기 복층이었네."],
  ["앱 지웠다. 이제 자유야.", "웹으로 보고 있잖아."],
  ["본전만 오면 나간다!", "그 대사 어제도 했어."],
  ["내일은 안 볼 거야.", "그래서 알람은 몇 시?"]
];
const HOPE: Exchange[] = [
  ["오늘은 왠지 느낌이 와!", "지난번에도 그랬잖아."],
  ["벌써 퇴사각인데?", "점심값부터 벌자."],
  ["나 드디어 웃어도 돼?", "입꼬리만. 아직은."],
  ["수익 인증할까?", "수수료도 뺐어?"],
  ["나 지금 무릎에 샀어!", "어느 쪽 무릎인데?"],
  ["내일도 여기서 만나!", "너도 결국 못 나갔구나."]
];
const TIES: Exchange[] = [
  ["우리 반반씩 부담할까?", "왜 손실만 반반인데?"],
  ["전문가 의견은 어때?", "엄마가 폰 내려놓으래."],
  ["나 지금 눈치 보는 중.", "다들 네 눈치 보던데?"],
  ["우리 뭐 기다리는 거야?", "누가 먼저 새로고침하나."],
  ["한 번만 더 볼까?", "그게 벌써 백 번째야."],
  ["이제 집에 갈까?", "여기 우리 집이잖아."]
];

function theaterScript(ratios: (number | null)[], first: number, span: number) {
  const lines: TheaterLine[] = [];
  let previous: number | null = null;
  for (let act = 0; act < THEATER_ACTS; act++) {
    const slot = Math.floor(first + span * act / THEATER_ACTS + 1e-8);
    const ratio = ratios[slot] ?? null;
    const delta = previous !== null && ratio !== null ? ratio - previous : 0;
    const swing = Math.abs(delta) >= .02;
    const close = ratio === null || (!swing && Math.abs(ratio - .5) < .015);
    const hope = close ? act % 2 === 0 : swing ? delta > 0 : ratio > .5;
    const pair = (close ? TIES : hope ? HOPE : FEAR)[act];
    for (const [reply, text] of pair.entries()) {
      const side = (reply ? !hope : hope) ? "bullish" : "bearish";
      const gesture = side === "bullish" ? act % 2 ? "dance" : "smug" : act % 2 ? "kneel" : "howl";
      lines.push({ id: lines.length, side, text, gesture, accent: swing || act === THEATER_ACTS - 1 });
    }
    previous = ratio;
  }
  return lines;
}
