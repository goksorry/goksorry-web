import { expect, test } from "@playwright/test";
import { compactPoints, formatPoints, pointProgress, pointRange, POINT_GRADES } from "../lib/points";

test("all twenty ranks start and end at the approved inclusive balances", () => {
  const titles = "꼬마 씨앗 새싹 일 정찰 탐험 길잡이 대장 왕 슈퍼 고수 달인 명인 거장 강철 황금 초인 불사 신화 전설".split(" ");
  const ends = [100, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 300000, 1000000, 3000000,
    10000000, 30000000, 100000000, 300000000, 1000000000, 2000000000, 5000000000, 9999999999];
  expect(new Set(POINT_GRADES.map((tier) => tier.color)).size).toBe(20);
  for (let i = 0; i < titles.length; i++) {
    const floor = i ? ends[i - 1] + 1 : 0;
    const atStart = pointProgress(String(floor));
    expect(atStart.grade).toBe(i + 1);
    expect(atStart.current.title).toBe(titles[i] + "개미");
    expect(atStart.percent).toBe(i === 19 ? 100 : 0);
    if (i === 19) break;
    expect(pointProgress(String(ends[i]))).toMatchObject({ grade: i + 1, percent: 100, remaining: 1n });
    expect(pointProgress(String(ends[i] - 1)).percent).toBeLessThan(100);
  }
  expect(pointRange(2)).toBe("101~1,000P");
  expect(pointRange(19)).toBe("50억P 초과~100억P 미만");
  expect(pointRange(20)).toBe("100억P 이상");
  expect(() => pointProgress("-1")).toThrow();
});

test("above 100억 remains legendary and decimal strings retain bigint precision", () => {
  for (const balance of ["10000000000", "10000000001", "9223372036854775807"]) {
    expect(pointProgress(balance)).toMatchObject({ grade: 20, next: undefined, remaining: 0n, percent: 100 });
  }
  expect(formatPoints("9223372036854775807")).toBe("9,223,372,036,854,775,807");
  expect(compactPoints("9999999999")).toBe("99.9억");
  expect(compactPoints("10000000000")).toBe("100억");
});
