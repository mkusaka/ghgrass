import { profilePath } from "../paths";
import type { Theme } from "../types";

export type Visit = { username: string; path: string; viewedAt: number };
export type HistorySnapshot = { users: Visit[]; pin: string | undefined };

/** Old history entries may still point at /api/:username. */
export function visitPath(visit: Visit, theme?: Theme) {
  const query = new URLSearchParams(visit.path.split("?")[1]);
  const year = query.get("year");
  return profilePath(visit.username, theme ?? (query.get("theme") === "dark" ? "dark" : "light"), year && /^\d{4}$/.test(year) ? Number(year) : undefined);
}

const pinKey = "pinnedUser";
let database: Promise<IDBDatabase> | undefined;

function openHistory() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("ghgrass", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("users", { keyPath: "username" });
      request.result.createObjectStore("settings");
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        database = undefined;
      };
      resolve(request.result);
    };
    request.onerror = () => {
      database = undefined;
      reject(request.error);
    };
  });
}

async function transact<T>(
  mode: IDBTransactionMode,
  operation: (users: IDBObjectStore, settings: IDBObjectStore) => () => T,
): Promise<T> {
  const db = await openHistory();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(["users", "settings"], mode);
    tx.onabort = () => reject(tx.error);
    const result = operation(tx.objectStore("users"), tx.objectStore("settings"));
    tx.oncomplete = () => resolve(result());
  });
}

export const readHistory = () => transact<HistorySnapshot>("readonly", (users, settings) => {
  const all = users.getAll(), pin = settings.get(pinKey);
  return () => ({ users: all.result, pin: pin.result });
});

export const recordVisit = (visit: Visit) => transact("readwrite", (users) => {
  users.put(visit);
  return () => {};
});

export const changeHistory = (username: string, action: "pin" | "remove") => transact("readwrite", (users, settings) => {
  const current = settings.get(pinKey);
  if (action === "remove") users.delete(username);
  current.onsuccess = () => {
    if (current.result === username) settings.delete(pinKey);
    else if (action === "pin") {
      // Another tab may have removed this card after we rendered it.
      const exists = users.getKey(username);
      exists.onsuccess = () => { if (exists.result) settings.put(username, pinKey); };
    }
  };
  return () => {};
});
