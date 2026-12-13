"use client";

import Link from "next/link";
import { usePointAccount } from "@/components/point-account";
import { PointBadge } from "@/components/point-badge";
import { formatPoints, POINT_GRADES, type PointSummary } from "@/lib/points";

export function PointLoadStatus() {
  const { failed, retry } = usePointAccount();
  return (
    <div className="point-load-status" role="status">
      {failed ? <>포인트를 불러오지 못했습니다. <button type="button" onClick={retry}>다시 시도</button></> : "포인트 불러오는 중…"}
    </div>
  );
}

export function PointStanding({ account }: { account: PointSummary }) {
  const { grade, balance } = account;
  return (
    <div className="point-standing">
      <div><PointBadge grade={grade} /><strong>{POINT_GRADES[grade - 1].title}</strong></div>
      <strong className="point-balance" data-long={balance.length > 14}>{formatPoints(balance)} <small>P</small></strong>
    </div>
  );
}

export function ProfilePoints() {
  const { account } = usePointAccount();
  return (
    <section className="point-card point-summary" aria-labelledby="point-title">
      <div className="point-heading">
        <h2 id="point-title">내 포인트</h2>
        <Link href="/profile/points">포인트 관리 <span aria-hidden="true">›</span></Link>
      </div>
      {account ? <PointStanding account={account} /> : <PointLoadStatus />}
    </section>
  );
}
