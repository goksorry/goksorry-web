import { expect, test } from "@playwright/test";
import { parseNaverIndexClose, parseNaverNasdaqClose, parseNaverUsdKrwClose } from "../lib/naver-market-data";
import {
  hasDueUpdownResult, latestUpdownResults, openUpdownCount, unseenUpdownResults, updownStakeOptions,
  type UpdownEntry, type UpdownState
} from "../lib/updown";

test("stake choices run from 10P to a fifth of the balance without duplicates", () => {
  expect(updownStakeOptions("1000")).toEqual([
    { label: "최소", stake: "10" }, { label: "5%", stake: "50" }, { label: "10%", stake: "100" }, { label: "최대", stake: "200" }
  ]);
  expect(updownStakeOptions("100")).toEqual([{ label: "최소", stake: "10" }, { label: "최대", stake: "20" }]);
  expect(updownStakeOptions("50")).toEqual([{ label: "최대", stake: "10" }]);
  expect(updownStakeOptions("49")).toEqual([]);
  expect(updownStakeOptions("9223372036854775807").at(-1)).toEqual({ label: "최대", stake: "1844674407370955161" });
});

test("the entry count covers open rounds the member can still afford", () => {
  const round = { id: "1", round_date: "2026-12-15", closes_at: "", settles_at: "" };
  const entry = { round_date: "2026-12-15", settles_at: "", side: "up" as const, stake: "10", status: "pending" as const, payout: "0" };
  const state = (balance: string): UpdownState => ({ balance, relief: null, relief_claimed_today: false, targets: [
    { id: "kospi", label: "코스피", round, entry, waiting: [], results: [], streak: 0 },
    { id: "kosdaq", label: "코스닥", round, entry: null, waiting: [], results: [], streak: 0 },
    { id: "nasdaq", label: "나스닥", round: null, entry: null, waiting: [], results: [], streak: 0 }
  ] });
  expect(openUpdownCount(state("1000"))).toBe(1);
  expect(openUpdownCount(state("49"))).toBe(0);
});

test("results show once per target and date, and a due entry marks the state as out of date", () => {
  const entry = (round_date: string, status: UpdownEntry["status"]): UpdownEntry =>
    ({ round_date, settles_at: `${round_date}T07:40:00Z`, side: "up", stake: "10", status, payout: "0" });
  const base = { round: null, entry: null, waiting: [], streak: 0 };
  const state: UpdownState = { balance: "1000", relief: null, relief_claimed_today: false, targets: [
    { ...base, id: "kospi", label: "코스피", results: [entry("2026-12-15", "won"), entry("2026-12-14", "lost")] },
    { ...base, id: "nasdaq", label: "나스닥", results: [entry("2026-12-14", "refunded")], waiting: [entry("2026-12-15", "pending")] },
    { ...base, id: "usdkrw", label: "달러/원", results: [] }
  ] };
  const keys = (results: { target: string; round_date: string }[]) => results.map((result) => `${result.target} ${result.round_date}`);
  expect(keys(unseenUpdownResults(state, {}))).toEqual(["kospi 2026-12-15", "kospi 2026-12-14", "nasdaq 2026-12-14"]);
  expect(keys(unseenUpdownResults(state, { kospi: "2026-12-14", nasdaq: "2026-12-14" }))).toEqual(["kospi 2026-12-15"]);
  expect(unseenUpdownResults(state, { kospi: "2026-12-15", nasdaq: "2026-12-14" })).toEqual([]);
  expect(keys(latestUpdownResults(state))).toEqual(["kospi 2026-12-15", "nasdaq 2026-12-14"]);
  expect(hasDueUpdownResult(state, Date.parse("2026-12-15T07:39:00Z"))).toBe(false);
  expect(hasDueUpdownResult(state, Date.parse("2026-12-15T07:40:00Z"))).toBe(true);
});

const rows = [
  { localTradedAt: "2026-12-11", closePrice: "5,064.32" },
  { localTradedAt: "2026-12-10", closePrice: "5,351.09" },
  { localTradedAt: "2026-12-08", closePrice: "5,260.88" }
];
const kospi = (marketStatus: string) => ({ itemCode: "KOSPI", marketStatus });

test("an index round settles from two rows of one daily list once the market has closed", () => {
  expect(parseNaverIndexClose("KOSPI", kospi("CLOSE"), rows, "2026-12-11")).toEqual({ state: "final", basis: 5351.09, result: 5064.32 });
  expect(parseNaverIndexClose("KOSPI", kospi("OPEN"), rows, "2026-12-11")).toEqual({ state: "pending" });
  // An older day is final even while today's session is open.
  expect(parseNaverIndexClose("KOSPI", kospi("OPEN"), rows, "2026-12-10")).toEqual({ state: "final", basis: 5260.88, result: 5351.09 });
});

test("a day the list skipped is a holiday, and a day it has not reached is still pending", () => {
  expect(parseNaverIndexClose("KOSPI", kospi("CLOSE"), rows, "2026-12-09")).toEqual({ state: "missing" });
  expect(parseNaverIndexClose("KOSPI", kospi("CLOSE"), rows, "2026-12-14")).toEqual({ state: "pending" });
  expect(parseNaverIndexClose("KOSPI", kospi("CLOSE"), rows, "2026-12-01")).toEqual({ state: "pending" });
  expect(parseNaverIndexClose("KOSPI", kospi("CLOSE"), rows.slice(2), "2026-12-08")).toEqual({ state: "pending" });
  expect(parseNaverIndexClose("KOSDAQ", kospi("CLOSE"), rows, "2026-12-11")).toEqual({ state: "pending" });
  expect(parseNaverIndexClose("KOSPI", kospi("CLOSE"), "<!DOCTYPE html>", "2026-12-11")).toEqual({ state: "pending" });
});

test("NASDAQ derives the previous close from the closed session's own quote", () => {
  const quote = {
    reutersCode: ".IXIC", closePrice: "23,587.96", compareToPreviousClosePrice: "253.62",
    localTradedAt: "2026-12-11T17:15:59-05:00", marketStatus: "CLOSE"
  };
  expect(parseNaverNasdaqClose(quote, "2026-12-11")).toEqual({ state: "final", basis: 23334.34, result: 23587.96 });
  expect(parseNaverNasdaqClose({ ...quote, marketStatus: "OPEN" }, "2026-12-11")).toEqual({ state: "pending" });
  expect(parseNaverNasdaqClose(quote, "2026-12-14")).toEqual({ state: "pending" });
  expect(parseNaverNasdaqClose(quote, "2026-12-10")).toEqual({ state: "missing" });
  expect(parseNaverNasdaqClose({ ...quote, reutersCode: ".DJI" }, "2026-12-11")).toEqual({ state: "pending" });
  expect(parseNaverNasdaqClose({ ...quote, compareToPreviousClosePrice: "0.00" }, "2026-12-11"))
    .toEqual({ state: "final", basis: 23587.96, result: 23587.96 });
});

test("USD/KRW compares the day's published rate with the previous day's", () => {
  const daily = { items: [
    { marketIndexCode: "FX_USDKRW", date: "2026-12-11", saleBaseRate: "1327.50" },
    { marketIndexCode: "FX_USDJPY", date: "2026-12-10", saleBaseRate: "9.99" },
    { marketIndexCode: "FX_USDKRW", date: "2026-12-10", saleBaseRate: "1332.50" },
    { marketIndexCode: "FX_USDKRW", date: "2026-12-08", saleBaseRate: "1330.00" }
  ] };
  expect(parseNaverUsdKrwClose(daily, "2026-12-11")).toEqual({ state: "final", basis: 1332.5, result: 1327.5 });
  expect(parseNaverUsdKrwClose(daily, "2026-12-09")).toEqual({ state: "missing" });
  expect(parseNaverUsdKrwClose({}, "2026-12-11")).toEqual({ state: "pending" });
});
