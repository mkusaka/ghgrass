import { useLayoutEffect, useState } from "hono/jsx/dom";
import type { RefObject } from "hono/jsx/dom";

export function Avatar({ username, size, lazy = false }: { username: string; size: number; lazy?: boolean }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <span class="avatar" aria-hidden="true">
      <span hidden={loaded}>{username[0]?.toUpperCase()}</span>
      <img
        width={size}
        height={size}
        alt=""
        loading={lazy ? "lazy" : undefined}
        referrerpolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        data-loaded={loaded ? "" : undefined}
        src={`https://github.com/${username}.png?size=${size * 2}`}
      />
    </span>
  );
}

export function useDismissMenus(root: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const outside = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      for (const menu of root.current?.querySelectorAll<HTMLDetailsElement>("details.disclosure[open]") ?? []) {
        if (!menu.contains(target)) menu.open = false;
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !(event.target instanceof Element)) return;
      const menu = event.target.closest<HTMLDetailsElement>("details.disclosure[open]");
      if (menu && root.current?.contains(menu)) {
        menu.open = false;
        menu.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("click", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("click", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [root]);
}
