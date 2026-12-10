import { expect, test } from "bun:test";

// Harness smoke test: proves `make check` runs the test stage.
test("harness runs tests", () => {
  expect(1 + 1).toBe(2);
});
