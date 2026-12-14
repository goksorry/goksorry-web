import "server-only";

import { fetchMarketDataText } from "@/lib/market-data-access";
import { parseNaverIndexClose, parseNaverNasdaqClose, parseNaverUsdKrwClose, type CloseQuote } from "@/lib/naver-market-data";
import { getServiceSupabaseClient } from "@/lib/supabase/service";
import {
  RELIEF_FLOOR, UPDOWN_RESULT_LIMIT, UPDOWN_TARGETS, type UpdownEntry, type UpdownEntryStatus, type UpdownSide, type UpdownState, type UpdownTarget
} from "@/lib/updown";

type RoundRow = { id: number; target: UpdownTarget; round_date: string; closes_at: string; settles_at: string; status?: string };
type EntryRow = {
  side: UpdownSide; stake: string; status: UpdownEntryStatus; payout: string; streak_after: number | null;
  updown_rounds: RoundRow;
};

const koreanDate = (now: number) => new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);

// One read of the account, today's relief receipt and recent entries. No
// request key, member identifier or other member's entry leaves this layer.
export async function readUpdownState(profileId: string): Promise<UpdownState | null> {
  const service = getServiceSupabaseClient({ cache: "no-store" });
  const [rounds, account] = await Promise.all([
    service.rpc("updown_open_rounds"),
    service.from("point_accounts")
      .select("balance::text,point_transactions(id::text),updown_entries(side,stake::text,status,payout::text,streak_after,updown_rounds(id,target,round_date,closes_at,settles_at))")
      .eq("profile_id", profileId)
      .eq("point_transactions.request_key", `relief:${koreanDate(Date.now())}`)
      .order("round_id", { referencedTable: "updown_entries", ascending: false })
      .limit(40, { referencedTable: "updown_entries" })
      .maybeSingle<{ balance: string; point_transactions: { id: string }[]; updown_entries: EntryRow[] }>()
  ]);
  if (rounds.error) throw new Error(rounds.error.message);
  if (account.error) throw new Error(account.error.message);
  if (!account.data) return null;

  const open: RoundRow[] = Array.isArray(rounds.data) ? rounds.data : [];
  const { balance, point_transactions: relief, updown_entries: entries } = account.data;
  const view = (row: EntryRow): UpdownEntry => ({
    round_date: row.updown_rounds.round_date, settles_at: row.updown_rounds.settles_at,
    side: row.side, stake: row.stake, status: row.status, payout: row.payout
  });
  const claimed = relief.length > 0;
  return {
    balance,
    relief: !claimed && BigInt(balance) < RELIEF_FLOOR ? String(RELIEF_FLOOR - BigInt(balance)) : null,
    relief_claimed_today: claimed,
    targets: UPDOWN_TARGETS.map(({ id, label }) => {
      const round = open.find((row) => row.target === id && row.status === "open") ?? null;
      const mine = entries.filter((row) => row.updown_rounds.target === id)
        .sort((a, b) => (a.updown_rounds.round_date < b.updown_rounds.round_date ? 1 : -1));
      const entry = round ? mine.find((row) => row.updown_rounds.id === round.id) : undefined;
      return {
        id, label,
        round: round && { id: String(round.id), round_date: round.round_date, closes_at: round.closes_at, settles_at: round.settles_at },
        entry: entry ? view(entry) : null,
        waiting: mine.filter((row) => row.status === "pending" && row !== entry).map(view),
        results: mine.filter((row) => row.status !== "pending").slice(0, UPDOWN_RESULT_LIMIT).map(view),
        streak: mine.find((row) => row.status === "won" || row.status === "lost")?.streak_after ?? 0
      };
    })
  };
}

export type UpdownActionError = "closed" | "duplicate" | "limit" | "relief_balance" | "relief_claimed" | "account";
const ACTION_ERRORS: Record<string, UpdownActionError> = {
  P0710: "closed", P0711: "duplicate", P0712: "limit", "23514": "limit",
  P0715: "relief_balance", P0716: "relief_claimed", P0002: "account"
};

async function runAction(name: string, args: Record<string, string>): Promise<UpdownActionError | null> {
  const { error } = await getServiceSupabaseClient({ cache: "no-store" }).rpc(name, args);
  if (!error) return null;
  const known = ACTION_ERRORS[error.code];
  if (known) return known;
  throw new Error(`${name}: ${error.code} ${error.message}`);
}

/** The database checks the deadline, the one entry per round and the stake limit. */
export const placeUpdownEntry = (profileId: string, roundId: string, side: UpdownSide, stake: string) =>
  runAction("updown_place_entry", { p_profile_id: profileId, p_round_id: roundId, p_side: side, p_stake: stake });

export const claimPointRelief = (profileId: string) => runAction("claim_point_relief", { p_profile_id: profileId });

const json = async (url: string): Promise<unknown> => JSON.parse(await fetchMarketDataText(url));

async function fetchClose(target: UpdownTarget, day: string): Promise<CloseQuote> {
  if (target === "nasdaq") {
    return parseNaverNasdaqClose(await json("https://stock.naver.com/api/securityService/index/.IXIC/basic"), day);
  }
  if (target === "usdkrw") {
    return parseNaverUsdKrwClose(await json("https://stock.naver.com/api/stockSecurity/exchange-rates/v2/USD/daily?bankType=hana&size=10"), day);
  }
  const code = target === "kospi" ? "KOSPI" : "KOSDAQ";
  const [basic, prices] = await Promise.all([
    json(`https://m.stock.naver.com/api/index/${code}/basic`),
    json(`https://m.stock.naver.com/api/index/${code}/price?page=1&pageSize=10`)
  ]);
  return parseNaverIndexClose(code, basic, prices, day);
}

const SETTLE_RETRY_MS = 60_000;
// A round still without a close this long after its settlement time is refunded.
const SETTLE_GIVE_UP_MS = 24 * 3_600_000;
let lastSettleAttempt = 0;

export type SettledRound = { target: UpdownTarget; round_date: string; status: string };

/**
 * Settle every round past its settlement time. The cron job forces a run.
 * Member reads call it at most once a minute per server instance, so a late
 * or failed cron run only delays results until the next visit.
 */
export async function settleDueUpdownRounds(force = false): Promise<SettledRound[]> {
  const now = Date.now();
  if (!force && now - lastSettleAttempt < SETTLE_RETRY_MS) return [];
  lastSettleAttempt = now;
  const service = getServiceSupabaseClient({ cache: "no-store" });
  const { data, error } = await service.from("updown_rounds")
    .select("id,target,round_date,closes_at,settles_at").eq("status", "open").lte("settles_at", new Date(now).toISOString())
    .order("round_date").order("id").limit(40).returns<RoundRow[]>();
  if (error) throw new Error(error.message);

  const settled: SettledRound[] = [];
  // Targets are independent. Rounds of one target settle in date order.
  await Promise.all(UPDOWN_TARGETS.map(async ({ id }) => {
    for (const round of (data ?? []).filter((row) => row.target === id)) {
      const quote = await fetchClose(id, round.round_date).catch((): CloseQuote => ({ state: "pending" }));
      if (quote.state === "pending" && now < Date.parse(round.settles_at) + SETTLE_GIVE_UP_MS) return;
      const result = await service.rpc("updown_settle_round", {
        p_round_id: round.id,
        p_basis: quote.state === "final" ? quote.basis : null,
        p_result: quote.state === "final" ? quote.result : null
      });
      if (result.error) throw new Error(`updown_settle_round: ${result.error.code} ${result.error.message}`);
      settled.push({ target: id, round_date: round.round_date, status: String(result.data) });
    }
  }));
  return settled;
}
