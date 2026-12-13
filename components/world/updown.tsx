"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { usePointAccount } from "@/components/point-account";
import { formatPoints } from "@/lib/points";
import {
  updownStakeOptions, UPDOWN_MIN_STAKE, type UpdownEntry, type UpdownSide, type UpdownState, type UpdownTargetState
} from "@/lib/updown";
import { WorldPanel, type PanelOrigin } from "./world-panel";
import "./updown.css";

type UpdownAction = { action: "relief" } | { round_id: string; side: UpdownSide; stake: string };

/** The member's updown state, shared by the entry buttons and the dialog. Guests make no request. */
export function useUpdown() {
  const { data } = useSession();
  const signedIn = !!data?.user;
  const memberId = data?.user?.profile_setup_required === false ? data.user.id : null;
  const points = usePointAccount();
  const refreshPoints = useRef(points.retry);
  refreshPoints.current = points.retry;
  const [loaded, setLoaded] = useState<{ id: string; state: UpdownState | null } | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!memberId) {
      setLoaded(null);
      return;
    }
    const controller = new AbortController();
    fetch("/api/updown", { cache: "no-store", signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((state: UpdownState | null) => setLoaded({ id: memberId, state }))
      .catch(() => { if (!controller.signal.aborted) setLoaded({ id: memberId, state: null }); });
    return () => controller.abort();
  }, [memberId, revision]);

  /** Returns the message to show when the server refused the action. */
  const act = useCallback(async (body: UpdownAction): Promise<string | null> => {
    if (!memberId) return "로그인이 필요합니다.";
    try {
      const response = await fetch("/api/updown", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
      });
      const payload = await response.json();
      // A refusal can mean the round or the balance changed. Show the current state next to the message.
      if (!response.ok) {
        setRevision((value) => value + 1);
        return typeof payload.error === "string" ? payload.error : "요청을 처리하지 못했습니다.";
      }
      setLoaded({ id: memberId, state: payload });
      refreshPoints.current();
      return null;
    } catch {
      return "요청을 처리하지 못했습니다. 연결을 확인해 주세요.";
    }
  }, [memberId]);

  const active = loaded?.id === memberId ? loaded : null;
  // A settlement changes the balance without any action here. Ask the shared
  // account to catch up, once per balance this state reports.
  const balance = active?.state?.balance, shown = points.account?.balance;
  const synced = useRef("");
  useEffect(() => {
    if (!balance || !shown || balance === shown || synced.current === balance) return;
    synced.current = balance;
    refreshPoints.current();
  }, [balance, shown]);
  return {
    signedIn, member: !!memberId, state: active?.state ?? null, failed: active?.state === null,
    reload: useCallback(() => setRevision((value) => value + 1), []), act
  };
}

const SIDE = { up: { label: "상승", mark: "▲" }, down: { label: "하락", mark: "▼" } } as const;
// Korea has no daylight saving time, so a fixed offset gives the wall clock.
const korean = (time: number | string) => new Date((typeof time === "string" ? Date.parse(time) : time) + 9 * 3_600_000).toISOString();
const dayLabel = (day: string) =>
  `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}(${"일월화수목금토"[new Date(`${day.slice(0, 10)}T00:00:00Z`).getUTCDay()]})`;
const timeLabel = (iso: string) => { const local = korean(iso); return `${dayLabel(local)} ${local.slice(11, 16)}`; };

function remaining(until: string, now: number) {
  const minutes = Math.floor((Date.parse(until) - now) / 60_000);
  if (minutes < 1) return "곧 마감";
  if (minutes < 60) return `${minutes}분 남음`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}시간 ${minutes % 60}분 남음` : `${Math.floor(hours / 24)}일 ${hours % 24}시간 남음`;
}

function resultText(entry: UpdownEntry) {
  const day = dayLabel(entry.round_date);
  if (entry.status === "won") return `${day} 적중 · +${formatPoints(entry.payout)}P`;
  if (entry.status === "lost") return `${day} 실패 · −${formatPoints(entry.stake)}P`;
  return `${day} 환불 · ${formatPoints(entry.payout)}P 돌려받음`;
}

// The row never changes size: the first press arms a side in place, the second
// confirms it, and the entry replaces the two buttons in the same box.
function TargetRow({ target, stake, now, act }: {
  target: UpdownTargetState; stake: string | null; now: number; act: (body: UpdownAction) => Promise<string | null>;
}) {
  const [armed, setArmed] = useState<UpdownSide | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { round, entry } = target;
  const heading = `updown-${target.id}`;
  // An armed side that is left alone, or whose amount changes, goes back to rest.
  useEffect(() => {
    if (!armed || busy) return;
    const timer = window.setTimeout(() => setArmed(null), 6000);
    return () => window.clearTimeout(timer);
  }, [armed, busy]);
  useEffect(() => setArmed(null), [stake]);

  const press = async (side: UpdownSide) => {
    setError("");
    if (!round || !stake) return;
    if (armed !== side) { setArmed(side); return; }
    setBusy(true);
    const message = await act({ round_id: round.id, side, stake });
    setBusy(false);
    setArmed(null);
    if (message) setError(message);
  };

  return <li className="updown-row" aria-labelledby={heading}>
    <div className="updown-row-head">
      <h3 id={heading}>{target.label}</h3>
      {target.streak >= 2 && <span className="updown-streak">{target.streak}연속 적중 중</span>}
      {round && <span className="updown-when">{dayLabel(round.round_date)} 종가 · {entry ? "참여 완료" : remaining(round.closes_at, now)}</span>}
    </div>
    {!round ? <p className="updown-slot">열린 회차가 없습니다.</p>
      : entry ? <p className="updown-slot updown-mine"><b>{SIDE[entry.side].mark} {SIDE[entry.side].label}</b>에 {formatPoints(entry.stake)}P · {timeLabel(entry.settles_at)} 이후 결과</p>
      : !stake ? <p className="updown-slot">{formatPoints(UPDOWN_MIN_STAKE * 5n)}P 이상 있어야 참여할 수 있어요.</p>
      : <div className="updown-sides" role="group" aria-label={`${target.label} 방향`}
          onBlur={(event) => { if (!busy && !event.currentTarget.contains(event.relatedTarget)) setArmed(null); }}>
        {(["up", "down"] as const).map((side) => (
          <button key={side} type="button" data-armed={armed === side || undefined} disabled={busy} onClick={() => press(side)}>
            {armed === side
              ? (busy ? "참여하는 중…" : `${SIDE[side].label}에 ${formatPoints(stake)}P 확정`)
              : <><span aria-hidden="true">{SIDE[side].mark}</span>{SIDE[side].label}</>}
          </button>
        ))}
      </div>}
    {error && <p className="updown-error" role="alert">{error}</p>}
    {target.waiting.map((waiting) => (
      <p key={waiting.round_date} className="updown-line updown-waiting">
        {dayLabel(waiting.round_date)} 회차 · {SIDE[waiting.side].label} {formatPoints(waiting.stake)}P · {timeLabel(waiting.settles_at)} 이후 결과
      </p>
    ))}
    {target.last && <p className="updown-line updown-result" data-status={target.last.status}>지난 결과 · {resultText(target.last)}</p>}
  </li>;
}

type Updown = ReturnType<typeof useUpdown>;

export function UpdownPanel({ updown, origin, onClose }: { updown: Updown; origin: PanelOrigin | null; onClose: () => void }) {
  const { signedIn, member, state, failed, reload, act } = updown;
  const [now, setNow] = useState(() => Date.now());
  const [reliefBusy, setReliefBusy] = useState(false);
  const [reliefError, setReliefError] = useState("");
  // One amount choice for every target. A percentage follows the balance as it changes.
  const [choice, setChoice] = useState("최소");
  const options = state ? updownStakeOptions(state.balance) : [];
  const selected = options.find((option) => option.label === choice) ?? options[0];
  // Fresh results and deadlines every time the dialog opens.
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 20_000);
    return () => window.clearInterval(timer);
  }, []);
  // When a deadline passes, ask once for the next round.
  const rolled = useRef("");
  useEffect(() => {
    const passed = state?.targets.find((target) => target.round && Date.parse(target.round.closes_at) <= now)?.round;
    if (!passed || rolled.current === passed.id) return;
    rolled.current = passed.id;
    reload();
  }, [state, now, reload]);

  const claim = async () => {
    setReliefBusy(true);
    setReliefError("");
    const message = await act({ action: "relief" });
    setReliefBusy(false);
    if (message) setReliefError(message);
  };

  return <WorldPanel title="주가 업다운" name="updown" modal origin={origin} side="center" onClose={onClose}>
    <div className="updown">
      <p className="updown-lead">다음 종가가 전 거래일 종가보다 오를지 내릴지 맞혀 보세요. 맞히면 건 포인트의 2배를 받아요.</p>
      {!signedIn ? <div className="updown-gate">
        <p>로그인하고 가입을 완료하면 1,000P로 참여할 수 있어요.</p>
        <GoogleSignInButton label="구글 로그인" callbackUrl={window.location.pathname + window.location.search} />
      </div> : !member ? <div className="updown-gate">
        <p>가입을 완료하면 1,000P로 참여할 수 있어요.</p>
        <Link href="/profile">가입 완료하기</Link>
      </div> : !state ? <p className="updown-status" role="status">
        {failed ? <>업다운을 불러오지 못했습니다. <button type="button" onClick={reload}>다시 시도</button></> : "불러오는 중…"}
      </p> : <>
        <p className="updown-balance">내 포인트 <strong>{formatPoints(state.balance)}P</strong></p>
        {state.relief ? <div className="updown-relief">
          <p>잔액이 100P 미만이에요. 하루 한 번 100P까지 채워 드려요.</p>
          <button type="button" disabled={reliefBusy} onClick={claim}>{reliefBusy ? "받는 중…" : `${formatPoints(state.relief)}P 받기`}</button>
          {reliefError && <p className="updown-error" role="alert">{reliefError}</p>}
        </div> : state.relief_claimed_today && BigInt(state.balance) < 100n
          && <p className="updown-relief">오늘의 빈손 구제는 이미 받았어요. 내일 다시 받을 수 있어요.</p>}
        {selected && <div className="updown-stake">
          <h3 id="updown-stake-label">한 번에 걸 포인트</h3>
          <div role="group" aria-labelledby="updown-stake-label">
            {options.map((option) => (
              <button key={option.label} type="button" aria-pressed={option === selected} onClick={() => setChoice(option.label)}>
                <span>{option.label}</span>{formatPoints(option.stake)}P
              </button>
            ))}
          </div>
          <p className="updown-hint">방향을 누르고 한 번 더 누르면 참여해요. 참여한 뒤에는 변경하거나 취소할 수 없어요.</p>
        </div>}
        <ul className="updown-list">
          {state.targets.map((target) => (
            <TargetRow key={`${target.id}-${target.round?.id ?? "none"}`} target={target} stake={selected?.stake ?? null} now={now} act={act} />
          ))}
        </ul>
      </>}
      <details className="updown-rules" open={!member}>
        <summary>규칙</summary>
        <ul>
          <li>대상마다 하루 한 번 참여해요. 한 번에 10P부터 잔액의 20%까지 걸 수 있어요.</li>
          <li>맞히면 건 포인트의 2배를 받아요. 같은 대상을 3번 연속 맞히면 10%, 그 뒤로 한 번에 10%씩 최대 50%를 더 받아요.</li>
          <li>틀리면 건 포인트를 잃어요. 종가가 같거나 휴장이면 모두 돌려받아요.</li>
          <li>코스피·코스닥·달러/원은 거래일 08:50, 나스닥은 22:00에 마감해요.</li>
          <li>잔액이 100P 미만이면 하루 한 번 100P까지 채울 수 있어요.</li>
        </ul>
      </details>
      <p className="world-footnote">실제 거래나 투자 권유가 아닙니다. 포인트는 현금으로 바꾸거나 다른 회원에게 줄 수 없습니다. 결과는 정산 시점에 확인한 시세로 정합니다.</p>
    </div>
  </WorldPanel>;
}
