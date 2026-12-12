"use client";

import { useEffect, useRef, useState } from "react";
import type { Team } from "@/lib/world-battle-rally";
import type { WorldFrame, WorldSummary } from "@/lib/world";

export function BattleControls({ stocks, stock, summary, reduced, onPick, onCheer }: {
  stocks: WorldFrame["stocks"]; stock: string; summary: WorldSummary; reduced: boolean;
  onPick: (symbol: string) => void; onCheer: (team: Team) => void;
}) {
  const [cheering, setCheering] = useState<Team | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    setCheering(null);
    return () => clearTimeout(timer.current);
  }, [stock, reduced]);
  const cheer = (team: Team) => {
    clearTimeout(timer.current);
    setCheering(team); onCheer(team);
    timer.current = setTimeout(() => setCheering(null), 1650);
  };
  const button = (team: Team, label: string) => !reduced && <button type="button" data-side={team} data-cheer={cheering === team || undefined}
    disabled={!summary[team]} onClick={() => cheer(team)} aria-label={label + " 응원"}>
    <svg viewBox="0 0 18 20" width="18" height="20" fill="currentColor" aria-hidden="true">
      <path d="M1 1h2v18H1zM4 2h5v1h4V2h4v10h-4v1H9v-1H4z"/>
    </svg>{label} 응원
  </button>;
  const selected = stocks.find((item) => item.symbol === stock);
  const active = summary.total >= 3 && (summary.bearish || summary.bullish);
  const note = reduced ? "동작 줄이기 · 전광판에서 진영별 근거 보기" : !active ? "표본이 적거나 방향성이 없어 경기 대기 중"
    : !summary.bearish || !summary.bullish ? "한 팀만 참가해 연습 중 · 응원은 내 화면에만"
    : "경기는 심리 비율에 따른 연출 · 응원은 내 화면에만";
  return <section className="world-court-controls" aria-label="코인 배구">
    {stocks.length > 0 && <aside aria-label="최근 6시간 언급 순위">
      {stocks.slice(0, 3).map((item, i) => <button key={item.symbol} type="button" aria-pressed={selected?.symbol === item.symbol}
        onClick={() => onPick(item.symbol === selected?.symbol ? "" : item.symbol)}>
        <span>{i + 1}위 · {item.total}건</span><strong>{item.name}</strong>
      </button>)}
    </aside>}
    <div>
      {button("bearish", "공포")}
      <label>
        <span>전장 종목</span>
        <strong>{selected?.name ?? "전체 커뮤니티"}</strong>
        <select aria-label="전장 종목 변경" value={selected?.symbol ?? ""} onChange={(event) => onPick(event.currentTarget.value)}>
          <option value="">전체 커뮤니티</option>
          {stocks.map((item, i) => <option key={item.symbol} value={item.symbol}>{i + 1}. {item.name} · {item.total}건</option>)}
        </select>
      </label>
      {button("bullish", "희망")}
    </div>
    <p role="status">{cheering ? (cheering === "bullish" ? "희망" : "공포") + "팀 응원 중! · 내 화면에만 표시" : note}</p>
  </section>;
}
