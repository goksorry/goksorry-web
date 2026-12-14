export const UPDOWN_TARGETS = [
  { id: "kospi", label: "코스피" },
  { id: "kosdaq", label: "코스닥" },
  { id: "nasdaq", label: "나스닥" },
  { id: "usdkrw", label: "달러/원" }
] as const;

export const UPDOWN_MIN_STAKE = 10n;
// The largest stake is the balance divided by this.
export const UPDOWN_STAKE_DIVISOR = 5n;
export const RELIEF_FLOOR = 100n;

export type UpdownTarget = (typeof UPDOWN_TARGETS)[number]["id"];
export type UpdownSide = "up" | "down";
export type UpdownEntryStatus = "pending" | "won" | "lost" | "refunded";

// Points are decimal strings, like the point account API.
export type UpdownEntry = {
  round_date: string;
  settles_at: string;
  side: UpdownSide;
  stake: string;
  status: UpdownEntryStatus;
  payout: string;
};

export type UpdownTargetState = {
  id: UpdownTarget;
  label: string;
  round: { id: string; round_date: string; closes_at: string; settles_at: string } | null;
  /** The member's entry in the open round. */
  entry: UpdownEntry | null;
  /** Entries in closed rounds that are not settled yet. */
  waiting: UpdownEntry[];
  /** The most recently settled entries, newest first. */
  results: UpdownEntry[];
  streak: number;
};

export type UpdownState = {
  balance: string;
  /** Points a relief claim would add now, or null when it is not available. */
  relief: string | null;
  relief_claimed_today: boolean;
  targets: UpdownTargetState[];
};

export const maxUpdownStake = (balance: string) => BigInt(balance) / UPDOWN_STAKE_DIVISOR;

/** Stake choices for a balance: the minimum, 5%, 10% and the 20% maximum, without duplicates. */
export function updownStakeOptions(balance: string): { label: string; stake: string }[] {
  const value = BigInt(balance);
  const max = value / UPDOWN_STAKE_DIVISOR;
  if (max < UPDOWN_MIN_STAKE) return [];
  const options: { label: string; stake: string }[] = [];
  for (const [label, stake] of [["최소", UPDOWN_MIN_STAKE], ["5%", value / 20n], ["10%", value / 10n], ["최대", max]] as const) {
    if (stake < UPDOWN_MIN_STAKE) continue;
    const same = options.findIndex((option) => option.stake === String(stake));
    // The maximum keeps its name when a percentage lands on the same amount.
    if (same === -1) options.push({ label, stake: String(stake) });
    else if (label === "최대") options[same] = { label, stake: String(stake) };
  }
  return options;
}

// Two rounds of one target can wait for a close at the same time, never more.
export const UPDOWN_RESULT_LIMIT = 2;

export type UpdownResult = UpdownEntry & { target: UpdownTarget; label: string };
/** The round date of the newest result the member has seen, per target. */
export type UpdownSeen = Partial<Record<UpdownTarget, string>>;

const resultsOf = ({ id, label, results }: UpdownTargetState): UpdownResult[] =>
  results.map((entry) => ({ ...entry, target: id, label }));

/** The newest result of every target. */
export const latestUpdownResults = (state: UpdownState) =>
  state.targets.flatMap((target) => resultsOf(target).slice(0, 1));

/** Results settled since the member last looked. Rounds of one target settle in date order. */
export const unseenUpdownResults = (state: UpdownState, seen: UpdownSeen) =>
  state.targets.flatMap((target) => resultsOf(target).filter((result) => result.round_date > (seen[target.id] ?? "")));

/** Whether an entry shown as pending can have a result by now, so this state may be out of date. */
export const hasDueUpdownResult = (state: UpdownState, now: number) =>
  state.targets.some(({ entry, waiting }) => [...waiting, ...(entry ? [entry] : [])].some((item) => Date.parse(item.settles_at) <= now));

/** Entries the member can still make today, for the entry button. */
export const openUpdownCount = (state: UpdownState) =>
  maxUpdownStake(state.balance) < UPDOWN_MIN_STAKE ? 0 : state.targets.filter((target) => target.round && !target.entry).length;
