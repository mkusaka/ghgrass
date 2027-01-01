import { homePath } from "./paths";
import type { Theme } from "./types";

export function BrandMark() {
  return <img class="brand-mark" src="/icon-192.png" alt="" width={24} height={24} />;
}

export function ProfileTitle({ username, theme }: { username: string; theme: Theme }) {
  return (
    <div class="profile-title">
      <a class="brand-icon" href={homePath(theme)} aria-label="ghgrass home"><BrandMark /></a>
      <h1><a href={`https://github.com/${username}`}>{username}</a></h1>
    </div>
  );
}
