import { useSyncExternalStore } from "react";

import { isSeason, type Season } from "./engine";

// The season shown lives in the URL (`?season=autumn`), so a reload, a
// shared link or the back button keeps it.
const listeners = new Set<() => void>();

/** The season picked in the URL, or null for today's, read outside React. */
export const readSeason = () => {
  const season = new URLSearchParams(window.location.search).get("season");
  return isSeason(season) ? season : null;
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
};

/** The season picked in the URL, or null for today's. */
export const useSeason = () => useSyncExternalStore(subscribe, readSeason, () => null);

/** `href` with the season being shown, so the next page shows it too. */
export const withSeason = (href: string, season: Season | null) => (season ? `${href}?season=${season}` : href);

export const writeSeason = (season: Season | null) => {
  const url = new URL(window.location.href);
  if (season) url.searchParams.set("season", season);
  else url.searchParams.delete("season");
  window.history.replaceState(window.history.state, "", url);
  for (const listener of listeners) listener();
};
