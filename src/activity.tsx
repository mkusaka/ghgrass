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

const format = (date: number | string, options: Intl.DateTimeFormatOptions) =>
  new Date(date).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
const day = (date: number | string) => format(date, { month: "short", day: "numeric" });
const count = (n: number, noun: string, plural = `${noun}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? noun : plural}`;
const github = (path: string) => `https://github.com/${path}`;

const ICONS = {
  pullRequest: "M1.5 3.25a2.25 2.25 0 1 1 3 2.122v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.25 2.25 0 0 1 1.5 3.25Zm5.677-.177L9.573.677A.25.25 0 0 1 10 .854V2.5h1A2.5 2.5 0 0 1 13.5 5v5.628a2.251 2.251 0 1 1-1.5 0V5a1 1 0 0 0-1-1h-1v1.646a.25.25 0 0 1-.427.177L7.177 3.427a.25.25 0 0 1 0-.354ZM3.75 2.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm0 9.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm8.25.75a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Z",
  merge: "M5.45 5.154A4.25 4.25 0 0 0 9.25 7.5h1.378a2.251 2.251 0 1 1 0 1.5H9.25A5.734 5.734 0 0 1 5 7.123v3.505a2.25 2.25 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.95-.218ZM4.25 13.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm8.5-4.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5ZM5 3.25a.75.75 0 1 0 0 .005V3.25Z",
  issueOpen: "M8 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Z",
  issueClosed: "M11.28 6.78a.75.75 0 0 0-1.06-1.06L7.25 8.69 5.78 7.22a.75.75 0 0 0-1.06 1.06l2 2a.75.75 0 0 0 1.06 0l3.5-3.5ZM16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0Zm-1.5 0a6.5 6.5 0 1 0-13 0 6.5 6.5 0 0 0 13 0Z",
  comment: "M1 2.75C1 1.784 1.784 1 2.75 1h10.5c.966 0 1.75.784 1.75 1.75v7.5A1.75 1.75 0 0 1 13.25 12H9.06l-2.573 2.573A1.458 1.458 0 0 1 4 13.543V12H2.75A1.75 1.75 0 0 1 1 10.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h2a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h4.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z",
};

const Monogram = ({ path, tone }: { path: string; tone: string }) => (
  <svg class={`icon ${tone}`} viewBox="0 0 16 16" aria-hidden="true"><path d={path} /></svg>
);

function CommitCounts({ data, login, start }: { data: Group; login: string; start: number }) {
  if (data.total === 0) return <></>;
  const max = data.list[0]?.count ?? 1;
  const month = new Date(start);
  const since = month.toISOString().slice(0, 10);
  const until = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
  return (
    <details open>
      <summary>
        Created {count(data.total, "commit")} in {count(data.repositories, "repository", "repositories")}
      </summary>
      <ul>
        {data.list.map((item) => (
          <li>
            <span>
              <a href={github(item.name)}>{item.name}</a>{" "}
              <a class="muted" href={`${github(item.name)}/commits?author=${login}&since=${since}&until=${until}`}>
                {count(item.count, "commit")}
              </a>
            </span>
            <i><u style={`width:${((item.count / max) * 100).toFixed(1)}%`}></u></i>
          </li>
        ))}
      </ul>
    </details>
  );
}

function StateBadges({ items }: { items: Contribution[] }) {
  const states = ["MERGED", "OPEN", "CLOSED"]
    .map((state) => [state, items.filter((item) => item.state === state).length] as const)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  return (
    <>
      {states.map(([state, n]) => (
        <>
          <span class={`state ${state.toLowerCase()}`}>{n}</span> {state.toLowerCase()}{" "}
        </>
      ))}
    </>
  );
}

function ContributionList({
  verb,
  noun,
  data,
  reviews = false,
}: {
  verb: string;
  noun: "pull request" | "issue";
  data: Group;
  reviews?: boolean;
}) {
  if (data.total === 0) return <></>;
  return (
    <details open>
      <summary>
        {verb} {count(data.total, noun)} in {count(data.repositories, "repository", "repositories")}
      </summary>
      {data.list.map((item) => {
        const items = item.items ?? [];
        return (
          <details class="repository">
            <summary>
              <span class="name">{item.name}</span>
              {reviews || !item.complete || items.length === 0 ? (
                <small>{count(item.count, noun)}</small>
              ) : (
                <span class="states"><StateBadges items={items} /></span>
              )}
            </summary>
            {items.length > 0 && (
              <ul>
                {items.slice(0, 25).map((contribution) => {
                  const state = contribution.state?.toLowerCase() ?? "";
                  const tone = noun === "issue" && state === "closed" ? "merged" : state;
                  return (
                    <li>
                      <span class="contribution">
                        {reviews ? (
                          <Monogram path={ICONS.comment} tone="muted" />
                        ) : noun === "issue" ? (
                          <Monogram path={state === "closed" ? ICONS.issueClosed : ICONS.issueOpen} tone={tone} />
                        ) : (
                          <Monogram path={state === "merged" ? ICONS.merge : ICONS.pullRequest} tone={tone} />
                        )}
                        <a href={contribution.url}>{contribution.title}</a>
                      </span>
                      <small>{day(contribution.date)}</small>
                    </li>
                  );
                })}
              </ul>
            )}
          </details>
        );
      })}
    </details>
  );
}

/**
 * A month of activity for the page to insert, followed by the button for the month before.
 * It has no colors, so both themes share it in the cache.
 */
export function renderActivity(activity: Activity) {
  const { login, start, end, more, restricted, commits, issues, pullRequests, reviews, created, popular } = activity;
  const empty = ![commits, issues, pullRequests, reviews, created].some(({ total }) => total) && !restricted;
  return String(
    <>
      <article tabindex={-1}>
        <h3>
          {format(start, { month: "long" })} <small>{new Date(start).getUTCFullYear()}</small>
        </h3>
        <CommitCounts data={commits} login={login} start={start} />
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
        <ContributionList verb="Opened" noun="pull request" data={pullRequests} />
        <ContributionList verb="Reviewed" noun="pull request" data={reviews} reviews />
        <ContributionList verb="Opened" noun="issue" data={issues} />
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
