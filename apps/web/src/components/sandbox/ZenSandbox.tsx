"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

import { createSandbox, isSeason, type Sandbox, type SandboxVariant, type Season } from "./engine";

const LABELS: Record<SandboxVariant, string> = {
  tray: "Zen sand garden. Pick up a tool from the tray beside the box, then drag on the sand to use it.",
  garden:
    "Zen sand garden. Click the rake to pick it up, drag on the sand to brush it, and click again to set it down. Drag the wooden disk to turn the garden.",
};

const SEASONS: { value: Season | null; label: string }[] = [
  { value: null, label: "Today" },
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
const writeSeason = (season: Season | null) => {
  const url = new URL(window.location.href);
  if (season) url.searchParams.set("season", season);
  else url.searchParams.delete("season");
  window.history.replaceState(null, "", url);
  for (const listener of seasonListeners) listener();
};

export default function ZenSandbox({ variant = "tray" }: { variant?: SandboxVariant }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sandboxRef = useRef<Sandbox | null>(null);
  const season = useSyncExternalStore(subscribeSeason, seasonFromUrl, () => null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const sandbox = createSandbox(canvas, { maxPixelRatio: 1.75, variant, season: seasonFromUrl() ?? undefined });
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
  }, [variant]);

  const pickSeason = (next: Season | null) => {
    sandboxRef.current?.setSeason(next);
    writeSeason(next);
  };

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-label={LABELS[variant]}
        className="block h-full w-full touch-none select-none"
      />
      {variant === "garden" && (
        <div
          role="group"
          aria-label="Season"
          className="absolute right-4 top-4 flex gap-0.5 rounded-full border border-[#d8cfc1] bg-[#f7f3ec]/85 p-1 text-xs text-[#5a4c40] shadow-sm backdrop-blur"
        >
          {SEASONS.map(({ value, label }) => (
            <button
              key={label}
              type="button"
              aria-pressed={season === value}
              onClick={() => pickSeason(value)}
              className="rounded-full px-3 py-1 transition-colors hover:bg-[#ebe3d6] aria-pressed:bg-[#5a4c40] aria-pressed:text-[#f7f3ec]"
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
