"use client";

import Link from "next/link";

import { HOME_PATHS } from "./engine";
import { useSeason, withSeason } from "./season";

/** The home garden's objects as links too, for keyboards and screen readers. */
export default function GardenPaths() {
  const season = useSeason();
  return (
    <nav aria-label="Garden paths">
      {Object.values(HOME_PATHS).map(({ href, label }) => (
        <Link
          key={href}
          href={withSeason(href, season)}
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:rounded-full focus:bg-zen-paper focus:px-3 focus:py-1 focus:text-xs focus:text-zen-ink"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
