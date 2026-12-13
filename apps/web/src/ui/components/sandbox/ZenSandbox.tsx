"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useSyncExternalStore } from "react";

import { SegmentedControl, SegmentedControlItem } from "@/ui/primitives/SegmentedControl";

import { createSandbox, HOME_PATHS, isSeason, type Sandbox, type SandboxVariant, type Season } from "./engine";

const LABELS: Record<SandboxVariant, string> = {
  home: "Zen garden with a maple tree in the middle. Each object in the garden leads somewhere: the rake leads to the sandbox. Drag the wooden disk to turn the garden.",
  tray: "Zen sand garden with a maple tree in the middle. Pick up a tool from the tray beside the box, then drag on the sand to use it.",
};

// "today" follows the calendar rather than pinning a season.
const SEASONS: { value: Season | "today"; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "spring", label: "Spring" },
  { value: "summer", label: "Summer" },
  { value: "autumn", label: "Autumn" },
  { value: "winter", label: "Winter" },
];

// The season shown lives in the URL (`?season=autumn`), so a reload or a
// shared link keeps it.
const seasonListeners = new Set<() => void>();
const seasonFromUrl = () => {
  const season = new URLSearchParams(window.location.search).get("season");
  return isSeason(season) ? season : null;
};
const subscribeSeason = (listener: () => void) => {
  seasonListeners.add(listener);
  return () => {
    seasonListeners.delete(listener);
  };
};
// A path keeps the season being shown, so the next page shows it too.
const withSeason = (href: string) => {
  const season = seasonFromUrl();
  return season ? `${href}?season=${season}` : href;
};
const writeSeason = (season: Season | null) => {
  const url = new URL(window.location.href);
  if (season) url.searchParams.set("season", season);
  else url.searchParams.delete("season");
  window.history.replaceState(null, "", url);
  for (const listener of seasonListeners) listener();
};

export default function ZenSandbox({ variant = "tray" }: { variant?: SandboxVariant }) {
  const sandboxRef = useRef<Sandbox | null>(null);
  const season = useSyncExternalStore(subscribeSeason, seasonFromUrl, () => null);
  const router = useRouter();

  // The canvas owns the sandbox: it is built when the canvas mounts and disposed when it unmounts.
  const mountSandbox = useCallback(
    (canvas: HTMLCanvasElement) => {
      const sandbox = createSandbox(canvas, {
        maxPixelRatio: 1.75,
        variant,
        season: seasonFromUrl() ?? undefined,
        navigate: (href) => router.push(withSeason(href)),
      });
      sandboxRef.current = sandbox;
      const observer = new ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect;
        sandbox.resize(width, height);
      });
      observer.observe(canvas);
      return () => {
        observer.disconnect();
        sandbox.dispose();
        sandboxRef.current = null;
      };
    },
    [variant, router],
  );

  const pickSeason = (next: Season | null) => {
    sandboxRef.current?.setSeason(next);
    writeSeason(next);
  };

  return (
    <>
      <canvas
        ref={mountSandbox}
        aria-label={LABELS[variant]}
        className="block h-full w-full touch-none select-none"
      />
      {variant === "home" && (
        // The garden's objects as links too, for keyboards and screen readers.
        <nav aria-label="Garden paths">
          {Object.values(HOME_PATHS).map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:rounded-full focus:bg-zen-paper focus:px-3 focus:py-1 focus:text-xs focus:text-zen-ink"
            >
              {label}
            </Link>
          ))}
        </nav>
      )}
      <SegmentedControl
        label="Season"
        value={season ?? "today"}
        onValueChange={(value) => pickSeason(isSeason(value) ? value : null)}
        className="absolute right-4 top-4 shadow-sm backdrop-blur"
      >
        {SEASONS.map(({ value, label }) => (
          <SegmentedControlItem key={value} value={value}>
            {label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </>
  );
}
