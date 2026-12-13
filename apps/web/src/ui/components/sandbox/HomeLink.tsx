"use client";

import Link from "next/link";
import { FiHome } from "react-icons/fi";

import { useSeason, withSeason } from "./season";

/** Back to the home garden, in the season being shown; the box carries the rake back with it. */
export default function HomeLink() {
  const season = useSeason();
  return (
    <Link
      href={withSeason("/", season)}
      aria-label="Home"
      title="Home"
      className="absolute left-4 top-4 inline-flex size-[calc(var(--control-height-sm)+8px)] items-center justify-center rounded-(--radius-control) border border-(--border) bg-(--surface-muted) text-(--text-muted) shadow-sm backdrop-blur transition-colors duration-(--duration-fast) ease-(--ease-standard) hover:text-(--foreground) motion-reduce:transition-none"
    >
      <FiHome aria-hidden className="size-3.5" />
    </Link>
  );
}
