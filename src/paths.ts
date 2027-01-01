import type { Theme } from "./types";

/** The canonical URL path of a graph (or, without an image, its page). */
export function apiPath(username: string, image: "svg" | "png" | undefined, theme: Theme, year?: number) {
  const query = [theme === "dark" && "theme=dark", year !== undefined && `year=${year}`].filter(Boolean).join("&");
  return `/api/${username}${image ? `.${image}` : ""}${query && `?${query}`}`;
}

export function activityPath(username: string, month: string) {
  return `/api/${username}/activity.json?month=${month}`;
}

export function contributionHeading(total: number, year?: number) {
  const period = year === undefined ? "in the last year" : `in ${year}`;
  return `${total.toLocaleString("en-US")} contribution${total === 1 ? "" : "s"} ${period}`;
}
