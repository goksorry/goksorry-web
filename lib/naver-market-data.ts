type MarketQuote = {
  value: number;
  change: number;
  percent: number;
  currentDate: string;
  previousDate?: string;
};

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const number = (value: unknown): number | null => {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim().replace(/,/g, "");
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
};

const date = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const day = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) ? day : undefined;
};

const previousDate = (rows: unknown[], currentDate: string, key: string): string | undefined =>
  rows.map((row) => date(record(row)[key])).filter((day): day is string => Boolean(day && day < currentDate)).sort().at(-1);

export const parseNaverNasdaqQuote = (basic: unknown, prices: unknown): MarketQuote | null => {
  const item = record(basic);
  if (item.reutersCode !== ".IXIC") return null;
  const value = number(item.closePrice);
  const change = number(item.compareToPreviousClosePrice);
  const percent = number(item.fluctuationsRatio);
  const currentDate = date(item.localTradedAt);
  if (value === null || value <= 0 || change === null || percent === null || !currentDate) return null;
  return {
    value, change, percent, currentDate,
    previousDate: previousDate(Array.isArray(prices) ? prices : [], currentDate, "localTradedAt")
  };
};

export const parseNaverUsdKrwQuote = (latest: unknown, daily: unknown): MarketQuote | null => {
  const item = record(latest);
  if (item.marketIndexCode !== "FX_USDKRW") return null;
  const value = number(item.saleBaseRate);
  const change = number(item.changePrice);
  const percent = number(item.changeRate);
  // The trading date can differ from the announcement's calendar date after midnight.
  const currentDate = date(item.date);
  if (value === null || value <= 0 || change === null || percent === null || !currentDate) return null;
  const rows = record(daily).items;
  return {
    value, change, percent, currentDate,
    previousDate: previousDate(Array.isArray(rows) ? rows : [], currentDate, "date")
  };
};

// Settlement closes for 주가 업다운. "pending": the day's close is not final
// yet. "missing": the source has moved past that day without a close for it.
export type CloseQuote = { state: "final"; basis: number; result: number } | { state: "pending" | "missing" };

const closeFromRows = (rows: unknown, dayKey: string, valueKey: string, day: string, open: boolean): CloseQuote => {
  const closes = (Array.isArray(rows) ? rows : []).flatMap((row) => {
    const rowDay = date(record(row)[dayKey]);
    const value = number(record(row)[valueKey]);
    return rowDay && value !== null && value > 0 ? [{ day: rowDay, value }] : [];
  }).sort((a, b) => (a.day < b.day ? 1 : -1));
  const index = closes.findIndex((close) => close.day === day);
  if (index === -1) {
    // Only a list that spans the day proves there was no session.
    const skipped = closes.some((close) => close.day > day) && closes.some((close) => close.day < day);
    return { state: skipped ? "missing" : "pending" };
  }
  const previous = closes[index + 1];
  if (!previous || (index === 0 && open)) return { state: "pending" };
  return { state: "final", basis: previous.value, result: closes[index].value };
};

export const parseNaverIndexClose = (code: "KOSPI" | "KOSDAQ", basic: unknown, prices: unknown, day: string): CloseQuote => {
  const item = record(basic);
  if (item.itemCode !== code) return { state: "pending" };
  return closeFromRows(prices, "localTradedAt", "closePrice", day, item.marketStatus !== "CLOSE");
};

// The daily list for this index is unavailable, so the previous close comes
// from the same latest quote: close minus change.
export const parseNaverNasdaqClose = (basic: unknown, day: string): CloseQuote => {
  const item = record(basic);
  const current = date(item.localTradedAt);
  const value = number(item.closePrice);
  const change = number(item.compareToPreviousClosePrice);
  if (item.reutersCode !== ".IXIC" || !current || value === null || value <= 0 || change === null) return { state: "pending" };
  if (current > day) return { state: "missing" };
  if (current < day || item.marketStatus !== "CLOSE") return { state: "pending" };
  const basis = Math.round((value - change) * 100) / 100;
  return basis > 0 ? { state: "final", basis, result: value } : { state: "pending" };
};

// Rates are read after the round's settlement time, so the day's row is used as published.
export const parseNaverUsdKrwClose = (daily: unknown, day: string): CloseQuote => {
  const rows = record(daily).items;
  return closeFromRows(
    Array.isArray(rows) ? rows.filter((row) => record(row).marketIndexCode === "FX_USDKRW") : [],
    "date", "saleBaseRate", day, false
  );
};
