import "server-only";

import { arePointsEnabled } from "@/lib/env";
import { POINT_GRADES, pointProgress, type PointHistory, type PointSummary, type PointTransaction } from "@/lib/points";
import { getServiceSupabaseClient } from "@/lib/supabase/service";

const HISTORY_PAGE_SIZE = 20;
const MINIMUMS = POINT_GRADES.map(({ minimum }) => minimum);

// Keep the balance and page in the same database snapshot. The header only
// needs the balance. No request key or member identifier leaves this layer.
export async function readPointAccount(
  profileId: string,
  summaryOnly: boolean,
  before: string | null
): Promise<PointSummary | PointHistory | null> {
  const service = getServiceSupabaseClient({ cache: "no-store" });
  const query = service.from("point_accounts")
    .select(summaryOnly ? "balance::text" : "balance::text,point_transactions(id::text,kind,amount::text,balance_after::text,created_at)")
    .eq("profile_id", profileId);
  if (!summaryOnly) {
    query.order("id", { referencedTable: "point_transactions", ascending: false })
      .limit(HISTORY_PAGE_SIZE + 1, { referencedTable: "point_transactions" });
    if (before) query.lt("point_transactions.id", before);
  }
  const { data, error } = await query.maybeSingle<{ balance: string; point_transactions?: PointTransaction[] }>();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const summary = { balance: data.balance, grade: pointProgress(data.balance).grade };
  if (summaryOnly) return summary;
  const rows = data.point_transactions ?? [];
  const transactions = rows.slice(0, HISTORY_PAGE_SIZE);
  return {
    ...summary,
    transactions,
    next_cursor: rows.length > HISTORY_PAGE_SIZE ? transactions[transactions.length - 1].id : null
  };
}

// Run outside cached post reads. One batched lookup returns only current
// grades, even when the same author appears in many comments or replies.
export async function readAuthorGrades(ids: (string | null)[]) {
  const grades = new Map<string, number>();
  if (!arePointsEnabled()) return grades;
  const profileIds = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!profileIds.length) return grades;
  const { data, error } = await getServiceSupabaseClient({ cache: "no-store" })
    .rpc("point_author_grades", { p_profile_ids: profileIds, p_minimums: MINIMUMS })
    .returns<{ profile_id: string; grade: number }[]>();
  if (error) {
    console.error("Point grade lookup failed", error.code);
    return grades;
  }
  if (Array.isArray(data)) {
    for (const row of data) grades.set(row.profile_id, row.grade);
  }
  return grades;
}

export async function readAuthorGrade(id: string | null) {
  return id ? (await readAuthorGrades([id])).get(id) ?? null : null;
}
