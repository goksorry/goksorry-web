"use client";

import { useEffect, useState, type CSSProperties, type MouseEventHandler } from "react";
import { formatPoints } from "@/lib/points";
import type { UpdownResult } from "@/lib/updown";
import { dayLabel, SIDE } from "./updown-format";
import "./updown-results.css";

const STATUS = { won: "적중", lost: "실패", refunded: "환불", pending: "대기" } as const;

function summarize(results: UpdownResult[]) {
  const won = results.filter((result) => result.status === "won").length;
  const lost = results.filter((result) => result.status === "lost").length;
  const received = results.reduce((sum, result) => sum + BigInt(result.payout), 0n);
  const title = won > 0 ? (results.length === 1 ? "적중했어요!" : `${results.length}개 중 ${won}개 적중!`)
    : lost > 0 ? "이번엔 빗나갔어요" : "건 포인트를 돌려받았어요";
  return { title, received, mood: won > 0 ? "won" : lost > 0 ? "lost" : "refunded" } as const;
}

function amount({ status, payout, stake }: UpdownResult) {
  return status === "lost" ? `−${formatPoints(stake)}P` : `+${formatPoints(payout)}P`;
}

/** Counts up to the total. Reduced motion shows the total at once. */
function useCountUp(total: bigint) {
  const [shown, setShown] = useState(0n);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setShown(total); return; }
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const progress = Math.min(1, Math.max(0, now - start) / 900);
      setShown(total * BigInt(Math.round((1 - (1 - progress) ** 3) * 1000)) / 1000n);
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [total]);
  return shown;
}

// Coins burst outward on a win, and marks drift down on a loss. CSS moves
// them, and they stay invisible when animation is off.
const PIECES = Array.from({ length: 22 }, (_, index) => {
  const angle = index / 22 * Math.PI * 2, reach = 90 + index * 37 % 90;
  return {
    "--x": `${Math.round(Math.cos(angle) * reach * 1.35)}px`, "--y": `${Math.round(Math.sin(angle) * reach * .75)}px`,
    "--left": `${4 + index * 7 % 22 * 4.2}%`, "--turn": `${index * 83 % 540 - 270}deg`, "--delay": `${index * 29 % 260}ms`
  } as CSSProperties;
});

export function UpdownResults({ results, onNext }: { results: UpdownResult[]; onNext: MouseEventHandler<HTMLButtonElement> }) {
  const { title, received, mood } = summarize(results);
  const shown = useCountUp(received);
  return <section className="updown-results" data-mood={mood} aria-label="지난 결과">
    <div className="updown-results-hero">
      {mood !== "refunded" && <div className="updown-burst" aria-hidden="true">{PIECES.map((style, index) => <i key={index} style={style} />)}</div>}
      <h3>{title}</h3>
      {received > 0n && <p>
        <span className="world-sr-only">받은 포인트 {formatPoints(received)}P</span>
        <span aria-hidden="true">받은 포인트<strong>{formatPoints(shown)}P</strong></span>
      </p>}
    </div>
    <ul>
      {results.map((result, index) => (
        <li key={`${result.target}-${result.round_date}`} data-status={result.status} style={{ "--order": index } as CSSProperties}>
          <div><b>{result.label}</b><small>{dayLabel(result.round_date)} · {SIDE[result.side].label}에 {formatPoints(result.stake)}P</small></div>
          <div><em>{STATUS[result.status]}</em><strong>{amount(result)}</strong></div>
        </li>
      ))}
    </ul>
    <button type="button" className="updown-results-next" onClick={onNext}>다음 회차 보기</button>
  </section>;
}
