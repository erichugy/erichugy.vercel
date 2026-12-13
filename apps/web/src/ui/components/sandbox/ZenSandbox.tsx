"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useLayoutEffect, useRef } from "react";

import { SegmentedControl, SegmentedControlItem } from "@/ui/primitives/SegmentedControl";

import { createSandbox, isSeason, type Sandbox, type SandboxVariant, type Season } from "./engine";
import { readSeason, useSeason, withSeason, writeSeason } from "./season";

/** Which page of the garden each route shows; the box stays put while it changes between them. */
const VARIANT_AT: Record<string, SandboxVariant> = {
  "/": "home",
  "/sandbox": "tray",
};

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

/**
 * The garden's box, shared by every route under it. It lives in their
 * layout, so moving between them turns the same box into the next page's
 * rather than starting a new one.
 */
export default function ZenSandbox() {
  const sandboxRef = useRef<Sandbox | null>(null);
  const season = useSeason();
  const router = useRouter();
  const variant = VARIANT_AT[usePathname()] ?? "home";

  // The canvas owns the sandbox: it is built when the canvas mounts and disposed when it unmounts.
  const mountSandbox = useCallback(
    (canvas: HTMLCanvasElement) => {
      const sandbox = createSandbox(canvas, {
        maxPixelRatio: 1.75,
        variant: VARIANT_AT[window.location.pathname] ?? "home",
        season: readSeason() ?? undefined,
        navigate: (href) => router.push(withSeason(href, readSeason())),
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
    [router],
  );

  // A new route turns the box into its page, and a new season (picked, or
  // come back to with the back button) regrows the tree, before the frame is painted.
  useLayoutEffect(() => {
    sandboxRef.current?.setVariant(variant);
  }, [variant]);
  useLayoutEffect(() => {
    sandboxRef.current?.setSeason(season);
  }, [season]);

  return (
    <>
      <canvas
        ref={mountSandbox}
        aria-label={LABELS[variant]}
        className="block h-full w-full touch-none select-none"
      />
      <SegmentedControl
        label="Season"
        value={season ?? "today"}
        onValueChange={(value) => writeSeason(isSeason(value) ? value : null)}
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
