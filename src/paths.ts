import type { Theme } from "./types";

function graphQuery(theme: Theme, year?: number) {
  const params = [theme === "dark" && "theme=dark", year !== undefined && `year=${year}`].filter(Boolean).join("&");
  return params ? `?${params}` : "";
}

export function profilePath(username: string, theme: Theme, year?: number) {
  return `/u/@${username}${graphQuery(theme, year)}`;
}

export function apiPath(username: string, image: "svg" | "png", theme: Theme, year?: number) {
  return `/api/${username}.${image}${graphQuery(theme, year)}`;
}

export function sitePath(page: "/" | "/history", theme: Theme) {
  return `${page}${graphQuery(theme)}`;
}

export function activityPath(username: string, month: string) {
  return `/api/${username}/activity.json?month=${month}`;
}

export function contributionHeading(total: number, year?: number) {
  const period = year === undefined ? "in the last year" : `in ${year}`;
  return `${total.toLocaleString("en-US")} contribution${total === 1 ? "" : "s"} ${period}`;
}
