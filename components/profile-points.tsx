"use client";

import { useState, type CSSProperties } from "react";
import { usePointAccount } from "@/components/point-account";
import { PointBadge } from "@/components/point-badge";
import { formatKstDateTime } from "@/lib/date-time";
import { POINT_GRADES, POINT_REASONS, formatPoints, pointProgress, pointRange, type PointHistory } from "@/lib/points";

function GradeList({ current }: { current: number }) {
  return (
    <ol className="point-grades" aria-label="개미의 내공 전체 등급표">
      {POINT_GRADES.map(({ title }, index) => (
        <li key={title} aria-current={current === index + 1 ? "true" : undefined}>
          <PointBadge grade={index + 1} />
          <strong>{title}</strong>
          <span>{pointRange(index + 1)}</span>
        </li>
      ))}
    </ol>
  );
}

function History({ initial }: { initial: PointHistory }) {
  const [rows, setRows] = useState(initial.transactions);
  const [cursor, setCursor] = useState(initial.next_cursor);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function loadMore() {
    if (!cursor || pending) return;
    setPending(true);
    setFailed(false);
    try {
      const response = await fetch(`/api/profile/points?before=${cursor}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Point history unavailable");
      const page: PointHistory = await response.json();
      setRows((previous) => previous.concat(page.transactions));
      setCursor(page.next_cursor);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="point-history">
      <ol aria-label="포인트 내역">
        {rows.map((row) => (
          <li key={row.id} data-long={row.amount.length > 10 || row.balance_after.length > 10}>
            <strong>{POINT_REASONS[row.kind]}</strong>
            <time dateTime={row.created_at}>{formatKstDateTime(row.created_at)}</time>
            <b data-credit={BigInt(row.amount) > 0n}>
              {BigInt(row.amount) > 0n ? "+" : ""}{formatPoints(row.amount)}P
            </b>
            <span>잔액 {formatPoints(row.balance_after)}P</span>
          </li>
        ))}
      </ol>
      {!rows.length ? <p className="muted">아직 포인트 내역이 없습니다.</p> : null}
      {failed ? <p className="error" role="alert">이전 내역을 불러오지 못했습니다.</p> : null}
      {cursor ? (
        <button type="button" className="btn-secondary" onClick={loadMore} disabled={pending}>
          {pending ? "불러오는 중…" : "이전 내역 더 보기"}
        </button>
      ) : null}
    </div>
  );
}

export function ProfilePoints({ showHistory = false }: { showHistory?: boolean }) {
  const { account, failed, retry } = usePointAccount();
  const [open, setOpen] = useState<"grades" | "history" | null>(showHistory ? "history" : null);
  if (!account) {
    return (
      <div className="point-card" role="status">
        {failed ? <>포인트를 불러오지 못했습니다. <button type="button" onClick={retry}>다시 시도</button></> : "개미의 내공 불러오는 중…"}
      </div>
    );
  }
  const { grade, current, percent, next, remaining } = pointProgress(account.balance);
  return (
    <section className="point-card" aria-labelledby="point-title" style={{ "--point-color": current.color } as CSSProperties}>
      <h2 id="point-title">개미의 내공</h2>
      <div className="point-standing">
        <div><PointBadge grade={grade} /><strong>{current.title}</strong></div>
        <strong className="point-balance" data-long={account.balance.length > 14}>{formatPoints(account.balance)} <small>P</small></strong>
      </div>
      <div className="point-meter">
        <div role="progressbar" aria-label="현재 등급 진행률" aria-valuenow={percent}>
          <span style={{ width: `${percent}%` }} />
        </div>
        <b>{percent}%</b>
      </div>
      <p className="point-next">
        {next ? <>다음 등급 <strong>{next.title}</strong>까지 <strong>{formatPoints(remaining)}P</strong></> : "최고 등급입니다. 포인트는 계속 적립할 수 있습니다."}
      </p>
      <div className="point-actions">
        <button type="button" className="btn-secondary" aria-expanded={open === "grades"} aria-controls="point-grades"
          onClick={() => setOpen(open === "grades" ? null : "grades")}>전체 등급표</button>
        <button type="button" className="btn-secondary" aria-expanded={open === "history"} aria-controls="point-history"
          onClick={() => setOpen(open === "history" ? null : "history")}>포인트 내역</button>
      </div>
      <div id="point-grades" hidden={open !== "grades"}>
        {open === "grades" && <GradeList current={grade} />}
      </div>
      <div id="point-history" hidden={open !== "history"}>
        {open === "history" && ("transactions" in account
          ? <History key={account.transactions[0]?.id} initial={account} />
          : <p role="status">내역 불러오는 중…</p>)}
      </div>
    </section>
  );
}
