import { readClientLocalStorageValue, writeClientLocalStorageValue } from "@/lib/browser-persistence";
import { CLIENT_PERSISTENCE_DEFINITIONS as STORAGE } from "@/lib/persistence-registry";
import type { UpdownResult, UpdownSeen } from "@/lib/updown";

/** What this browser has already shown. Another member's record counts as nothing seen. */
export function readUpdownSeen(memberId: string): UpdownSeen {
  try {
    const stored = JSON.parse(readClientLocalStorageValue(STORAGE.updownSeen) ?? "null");
    return stored?.member === memberId && stored.seen && typeof stored.seen === "object" ? stored.seen : {};
  } catch {
    return {};
  }
}

export function markUpdownSeen(memberId: string, results: UpdownResult[]) {
  const seen = { ...readUpdownSeen(memberId) };
  for (const { target, round_date: day } of results) if (day > (seen[target] ?? "")) seen[target] = day;
  writeClientLocalStorageValue(STORAGE.updownSeen, JSON.stringify({ member: memberId, seen }));
}
