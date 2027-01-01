import type { Activity, Contribution } from "../activity";

type Group = Activity["commits"];
const DAY_MS = 86_400_000;

const format = (date: number | string, options: Intl.DateTimeFormatOptions) =>
  new Date(date).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
const day = (date: number | string) => format(date, { month: "short", day: "numeric" });
const count = (n: number, noun: string, plural = `${noun}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? noun : plural}`;
const github = (path: string) => `https://github.com/${path}`;
function githubLink(value: string) {
  try {
    const url = new URL(value);
    return url.origin === "https://github.com" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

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
          <li key={item.name}>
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
          <details class="repository" key={item.name}>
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
                    <li key={contribution.url}>
                      <span class="contribution">
                        {reviews ? (
                          <Monogram path={ICONS.comment} tone="muted" />
                        ) : noun === "issue" ? (
                          <Monogram path={state === "closed" ? ICONS.issueClosed : ICONS.issueOpen} tone={tone} />
                        ) : (
                          <Monogram path={state === "merged" ? ICONS.merge : ICONS.pullRequest} tone={tone} />
                        )}
                        <a href={githubLink(contribution.url)}>{contribution.title}</a>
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

export function previousActivityMonth(activity: Activity) {
  return activity.more ? new Date(activity.start - DAY_MS).toISOString().slice(0, 7) : undefined;
}

/** Renders one month of the public activity returned by the JSON endpoint. */
export function ActivityMonth({ activity }: { activity: Activity }) {
  const { login, start, end, restricted, commits, issues, pullRequests, reviews, created, popular } = activity;
  const empty = ![commits, issues, pullRequests, reviews, created].some(({ total }) => total) && !restricted;
  return (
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
              <li key={name}>
                <a href={github(name)}>{name}</a>
                <small>
                  {language && (
                    <>
                      <b style={{ background: language.color && /^#[\da-f]{6}$/i.test(language.color) ? language.color : "currentColor" }}></b> {language.name} ·{" "}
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
              <a href={githubLink(popular.url)}>{popular.title}</a>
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
  );
}
