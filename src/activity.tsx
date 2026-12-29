import { GitHubError, queryContributions, SplittableError } from "./github";

const DAY_MS = 86_400_000;
// GitHub fails on months with many contributions, whatever is asked about them; their weeks work.
const SPLIT_DAYS = [7, 1];

const byRepository = (kind: string) =>
  `${kind}ContributionsByRepository(maxRepositories: 25) { repository { nameWithOwner isPrivate } contributions { totalCount } }`;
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
      ${["commit", "issue", "pullRequest", "pullRequestReview"].map(byRepository).join("\n      ")}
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
type ByRepository = ({ repository: Repository | null; contributions: { totalCount: number } } | null)[] | null;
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

/** `list` has the repositories with the most contributions, most first; `repositories` counts all. */
type Group = { total: number; repositories: number; list: { name: string; count: number }[] };
export type Activity = {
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

const group = (total = 0, repositories = 0, list: ByRepository = []): Group => ({
  total,
  repositories,
  list: (list ?? []).flatMap((item) =>
    item?.repository && !item.repository.isPrivate
      ? [{ name: item.repository.nameWithOwner, count: item.contributions.totalCount }]
      : [],
  ),
});

// ponytail: a repository outside the top 25 of a week misses that week's count, and those
// outside of every week's are not counted; raise maxRepositories if that matters.
function mergeGroups(groups: Group[]): Group {
  const counts = new Map<string, number>();
  for (const { name, count } of groups.flatMap(({ list }) => list)) counts.set(name, (counts.get(name) ?? 0) + count);
  return {
    total: groups.reduce((sum, { total }) => sum + total, 0),
    repositories: Math.max(counts.size, ...groups.map(({ repositories }) => repositories)),
    list: [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 25),
  };
}

/** Merges the activity of consecutive ranges, in date order. */
function merge(parts: Activity[]): Activity {
  const sum = (count: (part: Activity) => number) => parts.reduce((total, part) => total + count(part), 0);
  return {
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
        ),
        pullRequests: group(
          data.totalPullRequestContributions,
          data.totalRepositoriesWithContributedPullRequests,
          data.pullRequestContributionsByRepository,
        ),
        reviews: group(
          data.totalPullRequestReviewContributions,
          data.totalRepositoriesWithContributedPullRequestReviews,
          data.pullRequestReviewContributionsByRepository,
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

const format = (date: number | string, options: Intl.DateTimeFormatOptions) =>
  new Date(date).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
const day = (date: number | string) => format(date, { month: "short", day: "numeric" });
const count = (n: number, noun: string, plural = `${noun}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? noun : plural}`;
const github = (path: string) => `https://github.com/${path}`;

function RepositoryCounts({ verb, noun, data }: { verb: string; noun: string; data: Group }) {
  if (data.total === 0) return <></>;
  const max = data.list[0]?.count ?? 1;
  return (
    <details open>
      <summary>
        {verb} {count(data.total, noun)} in {count(data.repositories, "repository", "repositories")}
      </summary>
      <ul>
        {data.list.map((item) => (
          <li>
            <span>
              <a href={github(item.name)}>{item.name}</a> <small>{count(item.count, noun)}</small>
            </span>
            <i><u style={`width:${((item.count / max) * 100).toFixed(1)}%`}></u></i>
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * A month of activity for the page to insert, followed by the button for the month before.
 * It has no colors, so both themes share it in the cache.
 */
export function renderActivity(activity: Activity) {
  const { start, end, more, restricted, commits, issues, pullRequests, reviews, created, popular } = activity;
  const empty = ![commits, issues, pullRequests, reviews, created].some(({ total }) => total) && !restricted;
  return String(
    <>
      <article tabindex={-1}>
        <h3>
          {format(start, { month: "long" })} <small>{new Date(start).getUTCFullYear()}</small>
        </h3>
        <RepositoryCounts verb="Created" noun="commit" data={commits} />
        {created.total > 0 && (
          <details open>
            <summary>Created {count(created.total, "repository", "repositories")}</summary>
            <ul>
              {created.list.map(({ name, date, language }) => (
                <li>
                  <a href={github(name)}>{name}</a>
                  <small>
                    {language && (
                      <>
                        <b style={`background:${language.color ?? "currentColor"}`}></b> {language.name} ·{" "}
                      </>
                    )}
                    {day(date)}
                  </small>
                </li>
              ))}
            </ul>
          </details>
        )}
        {popular && popular.comments > 0 && (
          <details open>
            <summary>
              Created a pull request in {popular.repository} that received {count(popular.comments, "comment")}
            </summary>
            <ul>
              <li>
                <a href={popular.url}>{popular.title}</a>
                <small>{day(popular.date)}</small>
              </li>
            </ul>
          </details>
        )}
        <RepositoryCounts verb="Opened" noun="pull request" data={pullRequests} />
        <RepositoryCounts verb="Reviewed" noun="pull request" data={reviews} />
        <RepositoryCounts verb="Opened" noun="issue" data={issues} />
        {restricted > 0 && (
          <p>
            {count(restricted, "contribution")} in private repositories{" "}
            <small>
              {day(start)} – {day(end)}
            </small>
          </p>
        )}
        {empty && <p>No activity during this period.</p>}
      </article>
      {more && (
        <button type="button" data-month={new Date(start - DAY_MS).toISOString().slice(0, 7)}>
          Show more activity
        </button>
      )}
    </>,
  );
}
