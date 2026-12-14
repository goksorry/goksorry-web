export const SIDE = { up: { label: "상승", mark: "▲" }, down: { label: "하락", mark: "▼" } } as const;

// Korea has no daylight saving time, so a fixed offset gives the wall clock.
const korean = (time: string) => new Date(Date.parse(time) + 9 * 3_600_000).toISOString();

export const dayLabel = (day: string) =>
  `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}(${"일월화수목금토"[new Date(`${day.slice(0, 10)}T00:00:00Z`).getUTCDay()]})`;

export const timeLabel = (iso: string) => { const local = korean(iso); return `${dayLabel(local)} ${local.slice(11, 16)}`; };

export function remaining(until: string, now: number) {
  const minutes = Math.floor((Date.parse(until) - now) / 60_000);
  if (minutes < 1) return "곧 마감";
  if (minutes < 60) return `${minutes}분 남음`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}시간 ${minutes % 60}분 남음` : `${Math.floor(hours / 24)}일 ${hours % 24}시간 남음`;
}
