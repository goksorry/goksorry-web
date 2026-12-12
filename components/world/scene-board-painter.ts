import type { SceneBoardModel } from "@/lib/world-scene-boards";
import type { BoardBox, BoardImages } from "./board-layer";
import { BOARD, openBoard, type BoardPaintStyle, type BoardPen } from "./board-canvas";

const MOOD_MARK = { hope: BOARD.hope, fear: BOARD.fear } as Record<string, string>;

/**
 * Paints one non-plaza scene board: header (title, live status), the mood portrait in a left column, then the scene's
 * content. Layout adapts to the board's pixel size; whatever does not fit is left to the detail dialog.
 */
export function paintSceneBoard(model: SceneBoardModel, canvas: HTMLCanvasElement, box: BoardBox, style: BoardPaintStyle, images: BoardImages): void {
  const loading = model.state === "loading";
  const hint = loading ? "불러오는 중…" : model.state === "failed" ? "조회 실패 · 눌러서 열기" : model.scene === "theater" ? `${model.date} · ${model.timeline?.at ?? ""} KST` : model.status;
  const compact = box.height < 84;
  const title = model.scene === "battle" ? "코인 배구 · 최근 6시간" : model.title;
  const pen = openBoard(canvas, box, style, { title, hint: compact && !loading && model.scene === "theater" && model.line ? "근거 보기" : hint });
  if (!pen) return;
  pen.portrait(loading ? undefined : images.get(model.portrait.src), loading ? "" : model.portrait.caption, loading ? undefined : model.portrait.missing);
  if (loading) { pen.skeleton(); return; }
  const { ctx, body, small, top, bottom, left, right } = pen, width = right - left, mid = left + width / 2;

  if (model.scene === "battle") {
    // A wide board also lists the mention ranking the battle's stock is picked from, in a right column. Narrow boards
    // (portrait phones, which drop the portrait too) leave the whole width to the camps; the popup has the ranking.
    const rankW = pen.wide && width >= body * 26 && model.ranking.length ? Math.round(body * 10.5) : 0;
    if (rankW) { ranking(pen, model.ranking, right - rankW, rankW); pen.right = right - rankW - pen.pad; }
    const end = pen.right, w = end - left, h = bottom - top;
    const [fear, neutral, hope] = model.camps;
    const font = Math.max(small, Math.min(body * 1.1, h * .19));
    const head = compact ? 0 : Math.round(h * .24);
    if (!compact) {
      pen.font(font, 600); ctx.fillStyle = BOARD.dim;
      ctx.fillText(pen.clip(model.scope, w * .65), left, top + font);
      pen.alignRight("진영 보기 ↗", end, top + font);
    }
    const number = Math.floor((h - head) * .43);
    pen.font(number, 800);
    const textW = ctx.measureText(`공포 ${fear.value}  희망 ${hope.value}`).width;
    if (textW > w) pen.font(Math.floor(number * w / textW), 800);
    const baseline = top + head + (h - head) * .46;
    ctx.fillStyle = "#ff968e"; ctx.fillText(`공포 ${fear.value}`, left, baseline);
    ctx.fillStyle = "#ffcf67"; pen.alignRight(`희망 ${hope.value}`, end, baseline);
    const split = Math.round(w * (1 - (model.hope ?? .5)));
    const y = top + head + (h - head) * .57, bar = Math.max(3, h * .075);
    ctx.fillStyle = model.hope === null ? BOARD.line : "#eb6558"; ctx.fillRect(left, y, split, bar);
    ctx.fillStyle = model.hope === null ? BOARD.line : "#eab348"; ctx.fillRect(left + split, y, w - split, bar);
    pen.font(Math.min(font, (h - head) * .235), 600);
    ctx.fillStyle = model.fresh ? BOARD.gold : BOARD.dim;
    const detail = model.fresh || (compact ? model.scope : `${fear.sub}  ·  중립 ${neutral.value}  ·  ${hope.sub}`);
    pen.centre(pen.clip(detail, w), left + w / 2, bottom - 1);
    return;
  }

  // The large split is readable from the back row. The day trace doubles as the seek control below the stage.
  const h = bottom - top, t = model.timeline;
  if (!model.line || model.hope === null) {
    pen.font(Math.max(small, Math.min(h * .4, body * 1.65)), 700);
    ctx.fillStyle = BOARD.ink;
    pen.centre(pen.clip(model.headline, width), mid, top + h * .5);
  } else {
    const size = Math.round(Math.min(width / 10, h * (compact ? .58 : .43)));
    pen.font(size, 800);
    const hope = Math.round(model.hope * 100);
    ctx.fillStyle = "#ff9c95";
    ctx.fillText(`공포 ${100 - hope}%`, left, top + h * (compact ? .58 : .45));
    ctx.fillStyle = "#ffda86";
    pen.alignRight(`희망 ${hope}%`, right, top + h * (compact ? .58 : .45));
    // Segmented bulbs below the two leads, left to right in the same order as the actors.
    const n = 40;
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = i < Math.round((1 - model.hope) * n) ? "#f1827e" : "#edc36f";
      ctx.fillRect(left + width * i / n, top + h * (compact ? .79 : .57), width / n * .82, h * .105);
    }
  }
  if (compact) return;
  pen.font(Math.min(body, Math.max(small, Math.round(h * .18))), 600);
  ctx.fillStyle = BOARD.dim;
  const detail = model.line ? `${t?.state ?? model.line} · 근거 보기` : t?.recorded ?? "";
  pen.centre(pen.clip(detail, width), mid, top + h * .95);
}

/** The battle board's mention ranking: as many rows as fit, each marked by its mood, the battle's stock in gold (always listed). */
function ranking(pen: BoardPen, items: Extract<SceneBoardModel, { scene: "battle" }>["ranking"], x: number, w: number) {
  const { ctx, small, top, bottom } = pen, rowH = Math.round(small * 1.55);
  ctx.fillStyle = BOARD.line; ctx.fillRect(x - pen.pad / 2, top, 1, bottom - top);
  pen.font(small, 700); ctx.fillStyle = BOARD.dim; ctx.fillText(pen.clip("언급 순위 · 눌러서 고르기", w), x, top + small);
  const rows = Math.max(0, Math.floor((bottom - top - small * 1.5) / rowH));
  // The battle's own stock stays listed (in the last row) when it ranks below what fits.
  const shown = items.slice(0, rows), picked = items.find((item) => item.selected);
  if (picked && rows && !shown.includes(picked)) shown[rows - 1] = picked;
  shown.forEach((item, i) => {
    const y = top + small * 1.5 + rowH * (i + 1) - small * .35, indent = Math.round(small * .6);
    ctx.fillStyle = item.thin ? BOARD.neutral : MOOD_MARK[item.mood] ?? BOARD.neutral; ctx.fillRect(x, y - small * .85, 2, small);
    pen.font(small, item.selected ? 700 : 400); ctx.fillStyle = item.selected ? BOARD.gold : BOARD.ink;
    const countW = ctx.measureText(item.count).width;
    ctx.fillText(pen.clip(`${item.rank} ${item.name}`, w - indent - countW - small * .5), x + indent, y);
    ctx.fillStyle = item.selected ? BOARD.gold : BOARD.dim; pen.alignRight(item.count, x + w, y);
  });
}
