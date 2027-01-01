import { GitHubError, queryContributions, SplittableError } from "./github";

const DAY_MS = 86_400_000;
// GitHub fails on months with many contributions, whatever is asked about them; their weeks work.
const SPLIT_DAYS = [7, 1];

const countByRepository = (kind: string) =>
  `${kind}ContributionsByRepository(maxRepositories: 25) { repository { nameWithOwner isPrivate } contributions { totalCount } }`;
const itemsByRepository = (kind: string, item: string) =>
  `${kind}ContributionsByRepository(maxRepositories: 25) { repository { nameWithOwner isPrivate } contributions(first: 100) { totalCount nodes { occurredAt ${item} } } }`;
const QUERY = `query ($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    contributionsCollection(from: $from, to: $to) {
      hasActivityInThePast
      restrictedContributionsCount
      totalCommitContributions
      totalRepositoriesWithContributedCommits
      totalIssueContributions
      totalRepositoriesWithContributedIssues
      totalPullRequestContributions
      totalRepositoriesWithContributedPullRequests
      totalPullRequestReviewContributions
      totalRepositoriesWithContributedPullRequestReviews
      ${countByRepository("commit")}
      ${itemsByRepository("issue", "issue { title url state }")}
      ${itemsByRepository("pullRequest", "pullRequest { title url state }")}
      ${itemsByRepository("pullRequestReview", "pullRequest { title url state }")}
      repositoryContributions(first: 25) {
        totalCount
        nodes { occurredAt repository { nameWithOwner isPrivate primaryLanguage { name color } } }
      }
      popularPullRequestContribution {
        occurredAt
        pullRequest { title url comments { totalCount } repository { nameWithOwner isPrivate } }
      }
    }
  }
}`;

type Repository = { nameWithOwner: string; isPrivate: boolean };
type ContributionNode = {
  occurredAt: string;
  issue?: { title: string; url: string; state: string } | null;
  pullRequest?: { title: string; url: string; state: string } | null;
};
type ByRepository = ({
  repository: Repository | null;
  contributions: { totalCount: number; nodes?: (ContributionNode | null)[] | null } | null;
} | null)[] | null;
type Collection = {
  hasActivityInThePast: boolean;
  restrictedContributionsCount: number;
  totalCommitContributions: number;
  totalRepositoriesWithContributedCommits: number;
  totalIssueContributions: number;
  totalRepositoriesWithContributedIssues: number;
  totalPullRequestContributions: number;
  totalRepositoriesWithContributedPullRequests: number;
  totalPullRequestReviewContributions: number;
  totalRepositoriesWithContributedPullRequestReviews: number;
  commitContributionsByRepository: ByRepository;
  issueContributionsByRepository: ByRepository;
  pullRequestContributionsByRepository: ByRepository;
  pullRequestReviewContributionsByRepository: ByRepository;
  repositoryContributions: {
    totalCount: number;
    nodes:
      | ({
          occurredAt: string;
          repository: (Repository & { primaryLanguage: { name: string; color: string | null } | null }) | null;
        } | null)[]
      | null;
  } | null;
  popularPullRequestContribution: {
    occurredAt: string;
    pullRequest: { title: string; url: string; comments: { totalCount: number }; repository: Repository } | null;
  } | null;
};

export type Contribution = { title: string; url: string; date: string; state?: string };
type RepoGroup = { name: string; count: number; items?: Contribution[]; complete?: boolean };
/** `list` has the repositories with the most contributions, most first; `repositories` counts all. */
type Group = { total: number; repositories: number; list: RepoGroup[] };
export type Activity = {
  login: string;
  start: number;
  end: number;
  /** Whether there is any activity before `start`. */
  more: boolean;
  restricted: number;
  commits: Group;
  issues: Group;
  pullRequests: Group;
  reviews: Group;
  created: { total: number; list: { name: string; date: string; language?: { name: string; color: string | null } }[] };
  popular?: { title: string; url: string; comments: number; repository: string; date: string };
};

function group(
  total = 0,
  repositories = 0,
  list: ByRepository = [],
  field?: "issue" | "pullRequest",
): Group {
  return {
    total,
    repositories,
    list: (list ?? []).flatMap((item) => {
      if (!item?.repository || item.repository.isPrivate) return [];
      const contributions = item.contributions;
      const items = field
        ? (contributions?.nodes ?? [])
            .flatMap((node) => {
              const contribution = node?.[field];
              return node && contribution
                ? [{ title: contribution.title, url: contribution.url, date: node.occurredAt, state: contribution.state }]
                : [];
            })
            .sort((a, b) => b.date.localeCompare(a.date))
        : undefined;
      return [{
        name: item.repository.nameWithOwner,
        count: contributions?.totalCount ?? 0,
        ...(items
          ? { items, complete: (contributions?.nodes?.length ?? 0) >= (contributions?.totalCount ?? 0) }
          : {}),
      }];
    }),
  };
}

// ponytail: a repository outside the top 25 of a week misses that week's count, and those
// outside of every week's are not counted; raise maxRepositories if that matters.
function mergeGroups(groups: Group[]): Group {
  const repos = new Map<string, { count: number; items?: Map<string, Contribution>; complete: boolean }>();
  for (const { name, count, items, complete } of groups.flatMap(({ list }) => list)) {
    let repo = repos.get(name);
    if (!repo) repos.set(name, (repo = { count: 0, items: items ? new Map() : undefined, complete: true }));
    repo.count += count;
    if (items) {
      repo.items ??= new Map();
      for (const item of items) if (!repo.items.has(item.url)) repo.items.set(item.url, item);
      if (!complete) repo.complete = false;
    }
  }
  return {
    total: groups.reduce((sum, { total }) => sum + total, 0),
    repositories: Math.max(repos.size, ...groups.map(({ repositories }) => repositories)),
    list: [...repos]
      .map(([name, { count, items, complete }]) => ({
        name,
        count,
        ...(items
          ? { items: [...items.values()].sort((a, b) => b.date.localeCompare(a.date)), complete }
          : {}),
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 25),
  };
}

/** Merges the activity of consecutive ranges, in date order. */
function merge(parts: Activity[]): Activity {
  const sum = (count: (part: Activity) => number) => parts.reduce((total, part) => total + count(part), 0);
  return {
    login: parts[0]!.login,
    start: parts[0]!.start,
    end: parts.at(-1)!.end,
    more: parts[0]!.more,
    restricted: sum((part) => part.restricted),
    commits: mergeGroups(parts.map((part) => part.commits)),
    issues: mergeGroups(parts.map((part) => part.issues)),
    pullRequests: mergeGroups(parts.map((part) => part.pullRequests)),
    reviews: mergeGroups(parts.map((part) => part.reviews)),
    created: {
      total: sum((part) => part.created.total),
      list: parts
        .flatMap((part) => part.created.list)
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 25),
    },
    popular: parts.flatMap(({ popular }) => popular ?? []).sort((a, b) => b.comments - a.comments)[0],
  };
}

/** Fetches a user's public activity in `month` ("2026-12"), up to today (UTC). */
export async function fetchActivity(token: string, login: string, month: string, now = new Date()): Promise<Activity> {
  const [year, index] = month.split("-").map(Number) as [number, number];
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  const load = async (start: number, end: number): Promise<Activity> => {
    try {
      const data = await queryContributions<Collection>(QUERY, token, login, start, end);
      const popular = data.popularPullRequestContribution;
      const pullRequest = popular?.pullRequest;
      return {
        login,
        start,
        end,
        more: data.hasActivityInThePast ?? false,
        restricted: data.restrictedContributionsCount ?? 0,
        commits: group(
          data.totalCommitContributions,
          data.totalRepositoriesWithContributedCommits,
          data.commitContributionsByRepository,
        ),
        issues: group(
          data.totalIssueContributions,
          data.totalRepositoriesWithContributedIssues,
          data.issueContributionsByRepository,
          "issue",
        ),
        pullRequests: group(
          data.totalPullRequestContributions,
          data.totalRepositoriesWithContributedPullRequests,
          data.pullRequestContributionsByRepository,
          "pullRequest",
        ),
        reviews: group(
          data.totalPullRequestReviewContributions,
          data.totalRepositoriesWithContributedPullRequestReviews,
          data.pullRequestReviewContributionsByRepository,
          "pullRequest",
        ),
        created: {
          total: data.repositoryContributions?.totalCount ?? 0,
          list: (data.repositoryContributions?.nodes ?? []).flatMap((node) =>
            node?.repository && !node.repository.isPrivate
              ? [{
                  name: node.repository.nameWithOwner,
                  date: node.occurredAt,
                  language: node.repository.primaryLanguage ?? undefined,
                }]
              : [],
          ),
        },
        popular:
          popular && pullRequest && !pullRequest.repository.isPrivate
            ? {
                title: pullRequest.title,
                url: pullRequest.url,
                comments: pullRequest.comments.totalCount,
                repository: pullRequest.repository.nameWithOwner,
                date: popular.occurredAt,
              }
            : undefined,
      };
    } catch (error) {
      if (!(error instanceof SplittableError)) throw error;
      if (start === end) throw new GitHubError(502);
      const step = SPLIT_DAYS.find((days) => days < (end - start) / DAY_MS + 1)! * DAY_MS;
      const parts: Promise<Activity>[] = [];
      for (let from = start; from <= end; from += step) parts.push(load(from, Math.min(from + step - DAY_MS, end)));
      return merge(await Promise.all(parts));
    }
  };
  return load(Date.UTC(year, index - 1, 1), Math.min(today, Date.UTC(year, index, 0)));
}
