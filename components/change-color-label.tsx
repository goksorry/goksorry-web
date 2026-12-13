import type { ReactNode } from "react";
import type { ChangeColorMode } from "@/lib/change-color-mode";

/** Names of the 등락률 colour conventions (button labels for screen readers). */
export const CHANGE_COLOR_LABELS: Record<ChangeColorMode, string> = {
  kr: "한국식",
  us: "미국식",
  hybrid: "하이브리드"
};

/** The visible label of a 등락률 colour choice: its flag and up/down arrows drawn in that convention's colours. */
export const renderChangeColorLabel = (mode: ChangeColorMode): ReactNode => {
  if (mode === "hybrid") {
    return <span className="market-color-label market-color-label-hybrid">🔀</span>;
  }

  return (
    <span className={`market-color-label market-color-label-${mode}`}>
      <span className="market-color-flag">{mode === "kr" ? "🇰🇷" : "🇺🇸"}</span>
      <span className="market-color-arrow market-color-up">↑</span>
      <span className="market-color-arrow market-color-down">↓</span>
    </span>
  );
};
