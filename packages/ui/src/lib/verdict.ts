import type { Verdict } from "@ez-factcheck/core";

/** Colour is never the only signal: every verdict also has an icon and a text label. */
export const VERDICT_STYLE: Record<Verdict, { icon: string; chip: string; mark: string }> = {
  true: {
    icon: "✓",
    chip: "bg-green-100 text-green-900 dark:bg-green-900/50 dark:text-green-100",
    mark: "bg-green-100 dark:bg-green-900/50",
  },
  false: {
    icon: "✗",
    chip: "bg-red-100 text-red-900 dark:bg-red-900/50 dark:text-red-100",
    mark: "bg-red-100 dark:bg-red-900/50",
  },
  misleading: {
    icon: "⚠",
    chip: "bg-orange-100 text-orange-900 dark:bg-orange-900/50 dark:text-orange-100",
    mark: "bg-orange-100 dark:bg-orange-900/50",
  },
  unverifiable: {
    icon: "?",
    chip: "bg-neutral-200 text-neutral-900 dark:bg-neutral-700 dark:text-neutral-100",
    mark: "bg-neutral-200 dark:bg-neutral-700",
  },
  vague_guess: {
    icon: "≈",
    chip: "bg-yellow-100 text-yellow-900 dark:bg-yellow-900/50 dark:text-yellow-100",
    mark: "bg-yellow-100 dark:bg-yellow-900/50",
  },
};
