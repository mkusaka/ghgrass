import { expect, test } from "vitest";

import { visitPath } from "./history-db";

const legacy = { username: "octocat", path: "/api/octocat?theme=dark&year=2025", viewedAt: 0 };

test("opens an old pinned visit on the canonical profile, preserving theme and year", () => {
  expect(visitPath(legacy)).toBe("/u/@octocat?theme=dark&year=2025");
});

test("uses the current history theme when opening a card", () => {
  expect(visitPath(legacy, "light")).toBe("/u/@octocat?year=2025");
});
