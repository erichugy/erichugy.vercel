"use client";

import { useEffect, useRef } from "react";

import { createSandbox } from "./engine";

export default function ZenSandbox() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const sandbox = createSandbox(canvas, { maxPixelRatio: 1.75 });
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      sandbox.resize(width, height);
    });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      sandbox.dispose();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Zen sand garden. Pick up a tool from the tray beside the box, then drag on the sand to use it."
      className="block h-full w-full touch-none select-none"
    />
  );
}
