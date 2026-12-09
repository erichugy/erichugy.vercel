"use client";

import { useEffect, useRef } from "react";

import { createSandbox, type SandboxVariant } from "./engine";

const LABELS: Record<SandboxVariant, string> = {
  tray: "Zen sand garden. Pick up a tool from the tray beside the box, then drag on the sand to use it.",
  garden:
    "Zen sand garden. Click the rake to pick it up, hold the right mouse button to brush the sand, and click again to set it down. Drag the wooden disk to turn the garden.",
};

export default function ZenSandbox({ variant = "tray" }: { variant?: SandboxVariant }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const sandbox = createSandbox(canvas, { maxPixelRatio: 1.75, variant });
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      sandbox.resize(width, height);
    });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      sandbox.dispose();
    };
  }, [variant]);

  return (
    <canvas
      ref={canvasRef}
      aria-label={LABELS[variant]}
      className="block h-full w-full touch-none select-none"
    />
  );
}
