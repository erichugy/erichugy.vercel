"use client";

import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { createContext, use, useId, type KeyboardEvent, type ReactNode } from "react";

import { motionTokens } from "@/ui/primitives/motion-tokens";

interface SegmentedControlContextValue {
  value: string;
  onValueChange: (value: string) => void;
}

const SegmentedControlContext = createContext<SegmentedControlContextValue | null>(null);

// Arrow keys, Home and End move the selection like a tab list, wrapping at the ends.
const KEY_STEPS: Record<string, (index: number, last: number) => number> = {
  ArrowRight: (index, last) => (index === last ? 0 : index + 1),
  ArrowDown: (index, last) => (index === last ? 0 : index + 1),
  ArrowLeft: (index, last) => (index === 0 ? last : index - 1),
  ArrowUp: (index, last) => (index === 0 ? last : index - 1),
  Home: () => 0,
  End: (_, last) => last,
};

const moveSelection = (event: KeyboardEvent<HTMLDivElement>) => {
  const step = KEY_STEPS[event.key];
  if (!step) return;
  const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-slot=segmented-control-item]")];
  const current = items.findIndex((item) => item === document.activeElement);
  if (current < 0) return;
  event.preventDefault();
  const next = items[step(current, items.length - 1)];
  next.focus();
  next.click();
};

interface SegmentedControlProps {
  value: string;
  onValueChange: (value: string) => void;
  label: string;
  children: ReactNode;
  /** Layout only (position, margin, width). */
  className?: string;
}

/** Picks one of a few options; the selection glides between segments. */
export function SegmentedControl({ value, onValueChange, label, children, className }: SegmentedControlProps) {
  const id = useId();
  return (
    <SegmentedControlContext value={{ value, onValueChange }}>
      <LayoutGroup id={id}>
        <div
          role="group"
          aria-label={label}
          onKeyDown={moveSelection}
          className={`isolate inline-flex gap-0.5 rounded-(--radius-control) border border-(--border) bg-(--surface-muted) p-[3px] ${className ?? ""}`}
        >
          {children}
        </div>
      </LayoutGroup>
    </SegmentedControlContext>
  );
}

interface SegmentedControlItemProps {
  value: string;
  children: ReactNode;
}

export function SegmentedControlItem({ value, children }: SegmentedControlItemProps) {
  const context = use(SegmentedControlContext);
  const reduced = useReducedMotion();
  if (!context) throw new Error("SegmentedControlItem must be inside a SegmentedControl");
  const selected = context.value === value;

  // Only the selected segment is a tab stop; arrow keys reach the rest.
  return (
    <button
      type="button"
      data-slot="segmented-control-item"
      aria-pressed={selected}
      tabIndex={selected ? 0 : -1}
      onClick={() => context.onValueChange(value)}
      className="relative inline-flex min-h-(--control-height-sm) cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[calc(var(--radius-control)-4px)] px-3 text-(length:--text-control) font-medium text-(--text-muted) transition-colors duration-(--duration-fast) ease-(--ease-standard) [-webkit-tap-highlight-color:transparent] hover:text-(--foreground) active:text-(--foreground) aria-pressed:text-(--accent-foreground) motion-reduce:transition-none max-[380px]:px-2.5"
    >
      {selected && (
        <motion.span
          aria-hidden
          layoutId="selection"
          transition={reduced ? { duration: 0 } : motionTokens.spring.morph}
          className="absolute inset-0 -z-10 rounded-[inherit] border border-(--accent) bg-(--accent) shadow-(--shadow-resting)"
        />
      )}
      {children}
    </button>
  );
}
