import type { CSSProperties } from "react";
import { POINT_GRADES } from "@/lib/points";

export function PointBadge({ grade }: { grade?: number | null }) {
  const tier = grade ? POINT_GRADES[grade - 1] : null;
  if (!tier) return null;
  const label = `${grade}단 ${tier.title}`;
  return (
    <span className="point-badge" style={{ "--point-color": tier.color } as CSSProperties}
      title={label} role="img" aria-label={label}>
      <span className="point-ant" aria-hidden="true" />
      {grade}단
    </span>
  );
}
