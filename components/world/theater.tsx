"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { buildWorldReplay, worldDate, type WorldFrame, type WorldReplay } from "@/lib/world";
import { timelineY } from "@/lib/world-presentation";
import { LINE_SECONDS, theaterProgram, type TheaterPart, type TheaterLine } from "@/lib/world-theater-show";
import { THEATER_SECONDS, correctReplay, theaterTime, theaterSlotIndex, theaterTimeline, type TheaterTimeline, type TracePoint } from "@/lib/world-theater";
import { saveWorldPostcard } from "./world-postcard";
import { useWorldSnack } from "./world-snackbar";

/**
 * Replay controls of the theater. Owns loading, gap correction and playback; reports the shown frame (`onFrame`: null
 * where no record can be shown, `corrected` for a slot filled between two records, `pending` while the day's records are
 * still being fetched) and what the wall displays about the replay (`onTimeline`).
 */
const svgPoint = (p: TracePoint) => `${p.x * 600},${timelineY(p.index)}`;

export function TheaterControls({ date, onDate, onFrame, onTimeline, onPlaying, onHudHeight, onCue, paused, reduced, color }: {
  date: string; onDate: (date: string) => void; onFrame: (frame: WorldFrame | null, corrected: boolean, pending: boolean) => void; onTimeline: (timeline: TheaterTimeline | null) => void;
  onPlaying: (playing: boolean) => void; onHudHeight: (height: number) => void;
  onCue: (kind: "hope" | "fear") => void;
  paused: boolean; reduced: boolean; color: string;
}) {
  const [replay, setReplay] = useState<WorldReplay>(() => buildWorldReplay(date, []));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [preview, setPreview] = useState(true);
  const [highlight, setHighlight] = useState<TheaterPart>();
  const [message, setMessage] = useState("");
  const [shareLink, setShareLink] = useState("");
  const [retry, setRetry] = useState(0);
  const controls = useRef<HTMLElement>(null);
  const today = worldDate();
  const earliest = worldDate(new Date(Date.now() - 6 * 24 * 60 * 60_000));
  useEffect(() => {
    setLoading(true); setError(""); setPlaying(false);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      if (document.hidden) return;
      try {
        const response = await fetch(`/api/internal/world/replay?date=${encodeURIComponent(date)}`, { signal: controller.signal, cache: "no-store" });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "극장 기록 불러오기 실패");
        if (!Array.isArray(result.slots) || result.slots.length !== 144) throw new Error("극장 기록 형식 오류");
        setReplay(result); setError("");
      } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "기록을 불러오지 못했습니다."); }
      finally { if (!controller.signal.aborted) { setLoading(false); timer = setTimeout(() => void load(), 60_000); } }
    };
    void load();
    const visibility = () => { clearTimeout(timer); if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", visibility);
    return () => { controller.abort(); clearTimeout(timer); document.removeEventListener("visibilitychange", visibility); };
  }, [date, retry]);
  const corrected = useMemo(() => correctReplay(replay), [replay]);
  const program = useMemo(() => theaterProgram(corrected.slots), [corrected]);
  const { start, end, rate } = program;
  const finished = position >= end;
  const animating = playing && !paused && !reduced && !finished;
  useEffect(() => { onPlaying(animating); }, [onPlaying, animating]);
  useEffect(() => () => onPlaying(false), [onPlaying]);
  useEffect(() => {
    const panel = controls.current!;
    const stage = panel.parentElement!;
    const measure = () => onHudHeight(Math.ceil(stage.getBoundingClientRect().bottom - panel.getBoundingClientRect().top));
    const observer = new ResizeObserver(measure);
    observer.observe(panel); observer.observe(stage); measure();
    return () => observer.disconnect();
  }, [onHudHeight]);
  useEffect(() => {
    if (!animating) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now(), elapsed = (now - last) / 1000; last = now;
      setPosition((value) => Math.min(end, value + elapsed * rate));
    }, 100);
    return () => clearInterval(timer);
  }, [animating, end, rate]);
  useEffect(() => { if (finished || reduced) setPlaying(false); }, [finished, reduced]);
  const slotIndex = theaterSlotIndex(corrected, position);
  const slot = corrected.slots[slotIndex];
  useEffect(() => { onFrame(slot?.frame ?? null, !!slot?.corrected, loading && !slot?.frame); }, [slot, loading, onFrame]);
  // Unmounted (scene left, date changed): nothing is known about the next replay until it loads.
  useEffect(() => () => onFrame(null, false, true), [onFrame]);
  const elapsed = Math.min(THEATER_SECONDS, Math.max(0, (position - start) / rate));
  const lineIndex = Math.min(program.lines.length - 1, Math.floor(elapsed / LINE_SECONDS));
  const line = useMemo<TheaterLine | undefined>(() => {
    if (!slot?.frame) return;
    if (!highlight) return program.lines[lineIndex];
    const hope = highlight === "bullish";
    return { id: lineIndex, side: highlight, text: hope ? "지금이야! 캡처해!" : "내 잔고도 모자이크 좀…",
      gesture: hope ? "dance" : "howl", accent: true, highlight: true };
  }, [slot, highlight, program, lineIndex]);
  const speaker = animating ? line?.side : undefined;
  useEffect(() => {
    if (speaker) onCue(speaker === "bullish" ? "hope" : "fear");
  }, [lineIndex, speaker, onCue]);
  const stock = slot?.corrected ? null : slot?.frame?.stocks[0];
  const timeline = useMemo(() => ({ ...theaterTimeline(corrected, position, loading, elapsed), line, preview }), [corrected, position, loading, elapsed, line, preview]);
  useEffect(() => { onTimeline(timeline); }, [timeline, onTimeline]);
  useEffect(() => () => onTimeline(null), [onTimeline]);
  const recorded = replay.slots.filter((item) => item.frame);
  const lastFrame = recorded[recorded.length - 1]?.frame;
  useWorldSnack("theater-replay", error ? { text: error, tone: "error", action: { label: "다시 시도", run: () => setRetry((v) => v + 1) } } : null);
  const seek = (value: number, side?: TheaterPart) => {
    setHighlight(side);
    if (side) onCue(side === "bullish" ? "hope" : "fear");
    setPreview(false);
    setPlaying(false);
    setPosition(value);
  };
  const toggle = () => {
    setHighlight(undefined);
    setPreview(false);
    if (position < start || finished) setPosition(start);
    setPlaying((v) => !v);
  };
  const share = async () => {
    const url = new URL(window.location.href); url.searchParams.set("scene", "theater"); url.searchParams.set("date", date);
    for (const key of ["panels", "feed", "channels", "channel"]) url.searchParams.delete(key);
    setShareLink(url.toString());
    try {
      if (navigator.share) await navigator.share({ title: `${date} 오늘의 곡소리 한 컷`, url: url.toString() });
      else { await navigator.clipboard.writeText(url.toString()); setMessage("극장 링크를 복사했습니다. 최근 7일간 열 수 있습니다."); }
    } catch (e) { if (!(e instanceof Error && e.name === "AbortError")) setMessage("아래 링크를 복사해 공유하세요."); }
  };
  return <section ref={controls} className="world-theater-controls" aria-label="개미극장 재생 제어">
    <div className="world-theater-top">
      <label><span className="world-sr-only">기록 날짜</span><input type="date" min={earliest} max={today} value={date} onChange={(e) => { if (e.target.value >= earliest && e.target.value <= today) onDate(e.target.value); }} /></label>
      <span className="world-show-clock">{timeline.at} <small>KST</small></span>
      <span className="world-record-state">{timeline.state}</span>
      <div className="world-show-context">
        {line && <strong>제{Math.floor(line.id / 2) + 1}막</strong>}
        {stock && <span className="world-show-stock">언급 1위 <b>{stock.name}</b></span>}
        <span>{program.shifts[slotIndex] ?? timeline.count}</span>
      </div>
    </div>
    <div className="world-theater-actions">
      <button className="world-show-play" disabled={loading || !recorded.length || reduced} onClick={toggle} aria-label={playing ? "일시정지" : "재생"}>
        <span aria-hidden="true">{playing ? "Ⅱ" : finished ? "↻" : "▶"}</span>{playing ? "일시정지" : finished ? "다시 보기" : preview ? "30초 재생" : "이어 보기"}
      </button>
      <div className="world-show-track">
        <span className="world-show-scale" aria-hidden="true"><span>10</span><span>5</span><span>0</span></span>
        <svg viewBox="0 0 600 66" preserveAspectRatio="none" className="world-timeline" role="img" aria-label="곡소리 지수 추이. 높을수록 공포. 점선은 보정 구간, 빈 곳은 기록 없음.">
          {lastFrame && <rect x={start * 600 / THEATER_SECONDS} y="0" width={(end - start) * 600 / THEATER_SECONDS} height="66" fill="#f3cf87" opacity=".055" />}
          <path d="M0 8H600M0 34H600M0 60H600" stroke="currentColor" opacity=".16" />
          {timeline.lines.map((line, i) => line.points.length > 1
            ? <polyline key={i} points={line.points.map(svgPoint).join(" ")} fill="none" stroke="#f1ac91" strokeWidth={line.corrected ? 2 : 3} strokeLinecap="round" strokeDasharray={line.corrected ? "5 5" : undefined} opacity={line.corrected ? .6 : 1} data-corrected={line.corrected || undefined} />
            : <circle key={i} cx={line.points[0].x * 600} cy={timelineY(line.points[0].index)} r="3" fill="#f1ac91" />)}
          <path d={`M${timeline.cursor * 600} 0v66`} stroke="#ffe1a0" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="world-show-axis" aria-hidden="true"><span>00시</span><span>06시</span><span>12시</span><span>18시</span><span>24시</span></span>
        <label className="world-sr-only" htmlFor="world-seek">극장 시간 탐색</label>
        <input id="world-seek" type="range" min="0" max={THEATER_SECONDS} step="0.1" value={position} onChange={(e) => seek(Number(e.target.value))} aria-valuetext={`${timeline.at} KST · ${timeline.state}`} />
      </div>
    </div>
    {finished && lastFrame ? <div className="world-postcard-actions"><strong>마지막 기록 한 컷</strong><button onClick={() => void saveWorldPostcard(lastFrame, date, color).then(() => setMessage("PNG 저장 완료")).catch((e) => setMessage(String(e.message)))}>PNG 저장</button><button onClick={() => void share()}>링크 공유</button></div>
      : <div className="world-show-marks" role="group" aria-label="기록 시점 바로가기">
        {program.marks.map(({ slot: index, label, value, side }) => <button key={label} data-side={side} aria-current={slotIndex === index ? "true" : undefined}
          title={`${theaterTime(corrected.slots[index])} KST · ${label} ${value}`} onClick={() => seek((index + .5) * THEATER_SECONDS / corrected.slots.length, side)}>
          <span>{label}</span><b>{value}</b>
        </button>)}
        {!loading && !lastFrame && <span>저장된 기록이 없습니다. 다른 날짜를 골라보세요.</span>}
      </div>}
    <p className="world-show-note">{reduced ? "동작 줄이기 · 시간 막대나 시점 버튼으로 장면을 골라보세요." : "곡소리 지수 10분 기록 · 점선은 보정 · 대사는 창작"}</p>
    {shareLink && <input aria-label="극장 공유 링크" readOnly value={shareLink} onFocus={(e) => e.target.select()} />}
    <span role="status">{message}</span>
  </section>;
}
