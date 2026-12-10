import { describe, expect, test } from "bun:test";
import { EMPTY_DATE } from "./api";
import { formatDue, fromDateInput, isOverdue, toDateInput } from "./dates";

// [review-fix B2/W5] The date input is a local calendar date. These tests must pass in any TZ; CI-style runs:
//   TZ=Asia/Tokyo bun test web && TZ=America/Los_Angeles bun test web
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

describe(`date conversions (TZ=${tz})`, () => {
  test("fromDateInput sends local midnight as RFC3339", () => {
    const sent = fromDateInput("2026-03-05");
    const d = new Date(sent);
    expect(
      [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()],
      `local parts of ${sent}`,
    ).toEqual([2026, 3, 5, 0, 0]);
    if (tz === "Asia/Tokyo") expect(sent, "JST midnight is 15:00Z the day before").toBe("2026-03-04T15:00:00.000Z");
    if (tz === "America/Los_Angeles") expect(sent, "PST midnight is 08:00Z").toBe("2026-03-05T08:00:00.000Z");
  });

  test("clearing the input sends the zero date", () => {
    expect(fromDateInput(""), "empty input").toBe(EMPTY_DATE);
  });

  test("toDateInput shows the local date of the instant and round-trips", () => {
    expect(toDateInput(EMPTY_DATE), "zero date → empty input").toBe("");
    expect(toDateInput(""), "empty string → empty input").toBe("");
    for (const day of ["2026-01-01", "2026-03-08", "2026-11-01", "2026-12-31"])
      expect(toDateInput(fromDateInput(day)), `round trip of ${day}`).toBe(day);
    // An instant with a time of day keeps its local date (no slice of the UTC string).
    const instant = "2026-03-04T23:30:00Z";
    const local = new Date(instant);
    const want = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(local.getDate()).padStart(2, "0")}`;
    expect(toDateInput(instant), `local date of ${instant}`).toBe(want);
    if (tz === "Asia/Tokyo") expect(toDateInput(instant), "23:30Z is the next day in JST").toBe("2026-03-05");
    if (tz === "America/Los_Angeles") expect(toDateInput(instant), "23:30Z is 15:30 PST").toBe("2026-03-04");
  });

  test("formatDue displays the same local date as the input", () => {
    expect(formatDue(fromDateInput("2026-03-05")), "display matches input date").toBe("2026/3/5");
  });

  test("overdue only after the end of the due day in local time", () => {
    const due = fromDateInput("2026-03-05");
    const at = (h: number, day = 5) => new Date(2026, 2, day, h, 0, 0);
    expect(isOverdue(due, at(0)), "at local midnight of the due day").toBe(false);
    expect(isOverdue(due, at(23)), "late on the due day").toBe(false);
    expect(isOverdue(due, new Date(2026, 2, 5, 23, 59, 59, 999)), "last ms of the due day").toBe(false);
    expect(isOverdue(due, at(0, 6)), "start of the next day").toBe(true);
    expect(isOverdue(EMPTY_DATE, at(0, 6)), "no due date is never overdue").toBe(false);
  });
});
