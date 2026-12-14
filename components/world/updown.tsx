"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { usePointAccount } from "@/components/point-account";
import { formatPoints } from "@/lib/points";
import {
  hasDueUpdownResult, latestUpdownResults, unseenUpdownResults, updownStakeOptions, UPDOWN_MIN_STAKE,
  type UpdownResult, type UpdownSide, type UpdownState, type UpdownTargetState
} from "@/lib/updown";
import { dayLabel, remaining, SIDE, timeLabel } from "./updown-format";
import { UpdownResults } from "./updown-results";
import { markUpdownSeen, readUpdownSeen } from "./updown-seen";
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
    signedIn, memberId, state: active?.state ?? null, failed: active?.state === null,
    reload: useCallback(() => setRevision((value) => value + 1), []), act
  };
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
      {round && <p className="updown-when"><span>{dayLabel(round.round_date)} 종가</span><span>{entry ? "참여 완료" : remaining(round.closes_at, now)}</span></p>}
    </div>
    {!round ? <p className="updown-slot">열린 회차가 없습니다.</p>
      : entry ? <p className="updown-slot updown-mine"><b>{SIDE[entry.side].mark} {SIDE[entry.side].label}에 {formatPoints(entry.stake)}P</b><span>{timeLabel(entry.settles_at)} 이후 결과</span></p>
      : !stake ? <p className="updown-slot">{formatPoints(UPDOWN_MIN_STAKE * 5n)}P 이상 있어야 참여할 수 있어요.</p>
      : <div className="updown-sides" role="group" aria-label={`${target.label} 방향`}
          onBlur={(event) => { if (!busy && !event.currentTarget.contains(event.relatedTarget)) setArmed(null); }}>
        {(["up", "down"] as const).map((side) => (
          <button key={side} type="button" data-armed={armed === side || undefined} disabled={busy} onClick={() => press(side)}>
            {armed !== side ? <><span aria-hidden="true">{SIDE[side].mark}</span>{SIDE[side].label}</>
              : busy ? "참여하는 중…"
              : <><span>{SIDE[side].label}에 </span><span>{formatPoints(stake)}P 확정</span></>}
          </button>
        ))}
      </div>}
    {error && <p className="updown-error" role="alert">{error}</p>}
    {target.waiting.map((waiting) => (
      <p key={waiting.round_date} className="updown-waiting">
        {dayLabel(waiting.round_date)} 회차 · {SIDE[waiting.side].label} {formatPoints(waiting.stake)}P · {timeLabel(waiting.settles_at)} 이후 결과
      </p>
    ))}
  </li>;
}

/**
 * The results to show before the entries. Undefined until the state can be
 * trusted: a cached state whose entries are due waits for the fresh one, so
 * the dialog never jumps from the entries to a result. Decided once per opening.
 */
function useOpeningResults(memberId: string | null, state: UpdownState | null) {
  const opened = useRef({ state, at: Date.now() });
  const [results, setResults] = useState<UpdownResult[]>();
  useLayoutEffect(() => {
    if (results || !memberId || !state) return;
    if (state === opened.current.state && hasDueUpdownResult(state, opened.current.at)) return;
    const unseen = unseenUpdownResults(state, readUpdownSeen(memberId));
    markUpdownSeen(memberId, unseen);
    setResults(unseen);
  }, [results, memberId, state]);
  return [results, setResults] as const;
}

type Updown = ReturnType<typeof useUpdown>;

export function UpdownPanel({ updown, origin, onClose }: { updown: Updown; origin: PanelOrigin | null; onClose: () => void }) {
  const { signedIn, memberId, state, failed, reload, act } = updown;
  const [results, setResults] = useOpeningResults(memberId, state);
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

  const latest = state ? latestUpdownResults(state) : [];
  // The pressed button disappears with its view, so the dialog takes the focus.
  const show = (next: UpdownResult[]) => (event: MouseEvent<HTMLButtonElement>) => {
    const panel = event.currentTarget.closest<HTMLElement>("[data-world-panel]");
    setResults(next);
    panel?.focus();
    panel?.querySelector(".world-panel-body")?.scrollTo(0, 0);
  };

  return <WorldPanel title="주가 업다운" name="updown" modal origin={origin} side="center" onClose={onClose}>
    {results?.length ? <UpdownResults results={results} onNext={show([])} /> : <div className="updown">
      <p className="updown-lead">다음 종가가 전 거래일보다 오를까요, 내릴까요?<br />맞히면 건 포인트의 2배를 받아요.</p>
      {!signedIn ? <div className="updown-gate">
        <p>로그인하고 가입을 완료하면 1,000P로 참여할 수 있어요.</p>
        <GoogleSignInButton label="구글 로그인" callbackUrl={window.location.pathname + window.location.search} />
      </div> : !memberId ? <div className="updown-gate">
        <p>가입을 완료하면 1,000P로 참여할 수 있어요.</p>
        <Link href="/profile">가입 완료하기</Link>
      </div> : !state || !results ? <p className="updown-status" role="status">
        {failed ? <>업다운을 불러오지 못했습니다. <button type="button" onClick={reload}>다시 시도</button></> : state ? "결과를 확인하는 중…" : "불러오는 중…"}
      </p> : <>
        <div className="updown-account">
          <p className="updown-balance">내 포인트 <strong>{formatPoints(state.balance)}P</strong></p>
          {latest.length > 0 && <button type="button" onClick={show(latest)}>지난 결과</button>}
        </div>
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
          <p className="updown-hint">방향을 두 번 누르면 참여해요. 참여 후에는 변경하거나 취소할 수 없어요.</p>
        </div>}
        <ul className="updown-list">
          {state.targets.map((target) => (
            <TargetRow key={`${target.id}-${target.round?.id ?? "none"}`} target={target} stake={selected?.stake ?? null} now={now} act={act} />
          ))}
        </ul>
      </>}
      <details className="updown-rules" open={!memberId}>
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
    </div>}
  </WorldPanel>;
}
