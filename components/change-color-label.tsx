import type { ReactNode } from "react";
import type { ChangeColorMode } from "@/lib/change-color-mode";

/** Names of the 등락률 colour conventions (button labels for screen readers). */
export const CHANGE_COLOR_LABELS: Record<ChangeColorMode, string> = {
  kr: "한국식",
  us: "미국식",
  hybrid: "하이브리드"
};

/** Show the convention in words and preview the two fixed palettes. */
export const renderChangeColorLabel = (mode: ChangeColorMode): ReactNode => {
  if (mode === "hybrid") {
    return <span title="국내는 한국식, 미국은 미국식">시장별</span>;
  }

  return (
    <span className={`market-color-label market-color-label-${mode}`}>
      <span>{CHANGE_COLOR_LABELS[mode]}</span>
      <span aria-hidden="true" className="market-color-arrow market-color-up">↑</span>
      <span aria-hidden="true" className="market-color-arrow market-color-down">↓</span>
    </span>
  );
};
