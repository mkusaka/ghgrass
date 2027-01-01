import { afterEach, expect, test, vi } from "vitest";

import { fetchActivity } from "./activity";
import type { Activity } from "./activity";
import { ActivityMonth, previousActivityMonth } from "./client/activity-month";

const renderMonth = (activity: Activity) => String(ActivityMonth({ activity }));

afterEach(() => vi.unstubAllGlobals());

const repository = (nameWithOwner: string, isPrivate = false) => ({ nameWithOwner, isPrivate, primaryLanguage: null });
const now = new Date("2026-12-30T12:00:00Z");

// Answers like GitHub: ranges longer than `maxDays` fail, others have 2 commits.
function stubGitHub(maxDays: number, extra: object = {}) {
  const ranges: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { from, to } = JSON.parse(init.body as string).variables;
    ranges.push(`${from.slice(0, 10)} ${to.slice(0, 10)}`);
    if (Date.parse(to) - Date.parse(from) > maxDays * 86_400_000) return Response.json({ errors: [{}] });
    return Response.json({ data: { user: { contributionsCollection: {
      hasActivityInThePast: from.startsWith("2026-11-01") || from.startsWith("2026-12-01"),
      restrictedContributionsCount: 1,
      totalCommitContributions: 2,
      totalRepositoriesWithContributedCommits: 1,
      commitContributionsByRepository: [{ repository: repository("octocat/hello"), contributions: { totalCount: 2 } }],
      ...extra,
    } } } });
  });
  return ranges;
}

test("fetches the current month up to today and links to the month before", async () => {
  const ranges = stubGitHub(31);
  const activity = await fetchActivity("token", "octocat", "2026-12", now);
  const html = renderMonth(activity);
  expect(ranges).toEqual(["2026-12-01 2026-12-30"]);
  expect(html).toContain("Created 2 commits in 1 repository<");
  expect(html).toContain("Dec 1 – Dec 30");
  expect(previousActivityMonth(activity)).toBe("2026-11");
});

test("adds up the weeks of a month that GitHub fails on", async () => {
  const ranges = stubGitHub(7);
  const activity = await fetchActivity("token", "octocat", "2026-11", now);
  expect(ranges.slice(1)).toEqual([
    "2026-11-01 2026-11-07", "2026-11-08 2026-11-14", "2026-11-15 2026-11-21", "2026-11-22 2026-11-28", "2026-11-29 2026-11-30",
  ]);
  expect(activity).toMatchObject({
    more: true,
    restricted: 5,
    commits: { total: 10, repositories: 1, list: [{ name: "octocat/hello", count: 10 }] },
  });
});

test("links commit counts and expands pull requests, issues and reviews by repository", async () => {
  const hello = repository("octocat/hello");
  const contribution = (field: "issue" | "pullRequest", title: string, url: string, state: string, occurredAt: string) => ({
    occurredAt,
    [field]: { title, url, state },
  });
  const byRepository = (nodes: object[], totalCount = nodes.length) => [
    { repository: hello, contributions: { totalCount, nodes } },
  ];
  stubGitHub(31, {
    totalPullRequestContributions: 2,
    totalRepositoriesWithContributedPullRequests: 1,
    pullRequestContributionsByRepository: byRepository([
      contribution("pullRequest", "Fix bug", "https://github.com/octocat/hello/pull/1", "MERGED", "2026-12-08T00:00:00Z"),
      contribution("pullRequest", "Add feature", "https://github.com/octocat/hello/pull/2", "OPEN", "2026-12-05T00:00:00Z"),
    ]),
    totalIssueContributions: 2,
    totalRepositoriesWithContributedIssues: 1,
    issueContributionsByRepository: byRepository([
      contribution("issue", "Bug report", "https://github.com/octocat/hello/issues/3", "CLOSED", "2026-12-07T00:00:00Z"),
      contribution("issue", "Feature request", "https://github.com/octocat/hello/issues/4", "OPEN", "2026-12-06T00:00:00Z"),
    ]),
    totalPullRequestReviewContributions: 1,
    totalRepositoriesWithContributedPullRequestReviews: 1,
    pullRequestReviewContributionsByRepository: byRepository([
      contribution("pullRequest", "Reviewed PR", "https://github.com/octocat/hello/pull/5", "OPEN", "2026-12-04T00:00:00Z"),
    ]),
  });
  const html = renderMonth(await fetchActivity("token", "octocat", "2026-12", now));
  expect(html).toContain(
    'href="https://github.com/octocat/hello/commits?author=octocat&amp;since=2026-12-01&amp;until=2027-01-01">2 commits</a>',
  );
  expect(html).toContain("Opened 2 pull requests in 1 repository");
  expect(html).toContain("Opened 2 issues in 1 repository");
  expect(html).toContain("Reviewed 1 pull request in 1 repository");
  expect(html).toContain('<details class="repository">');
  expect(html).toContain('<span class="name">octocat/hello</span>');
  expect(html).toContain('class="state merged">1</span> merged');
  expect(html).toContain('class="state open">1</span> open');
  expect(html).toContain('href="https://github.com/octocat/hello/pull/1">Fix bug</a>');
  expect(html).toContain('href="https://github.com/octocat/hello/pull/2">Add feature</a>');
  expect(html).toContain('href="https://github.com/octocat/hello/issues/3">Bug report</a>');
  expect(html).toContain('href="https://github.com/octocat/hello/issues/4">Feature request</a>');
  expect(html).toContain('href="https://github.com/octocat/hello/pull/5">Reviewed PR</a>');
  expect(html).toContain("1 pull request</small>");
});

test("has no previous month once there is no earlier activity", async () => {
  stubGitHub(31, { hasActivityInThePast: false });
  expect(previousActivityMonth(await fetchActivity("token", "octocat", "2026-11", now))).toBeUndefined();
});

test("escapes titles and leaves out private repositories", async () => {
  const secret = repository("octocat/secret", true);
  const pullRequest = { title: "<img onerror=x>", url: "https://github.com/a/b/pull/1", comments: { totalCount: 3 } };
  const popular = (repo: object) => ({
    popularPullRequestContribution: { occurredAt: "2026-12-08T00:00:00Z", pullRequest: { ...pullRequest, repository: repo } },
  });
  stubGitHub(31, popular(repository("a/b")));
  const html = renderMonth(await fetchActivity("token", "octocat", "2026-12", now));
  expect(html).toContain("&lt;img onerror=x&gt;");
  expect(html).not.toContain("<img");

  stubGitHub(31, {
    ...popular(secret),
    commitContributionsByRepository: [{ repository: secret, contributions: { totalCount: 2 } }],
    repositoryContributions: { totalCount: 1, nodes: [{ occurredAt: "2026-12-08T00:00:00Z", repository: secret }] },
  });
  const activity = await fetchActivity("token", "octocat", "2026-12", now);
  expect(JSON.stringify(activity)).not.toContain("secret");
  expect(renderMonth(activity)).not.toContain("secret");
});
