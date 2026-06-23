"use client";

import { cn } from "@/components/cn";
import type { Platform, ResearchResponse } from "@/lib/shared/types";

type KeywordChipsProps = {
  data: ResearchResponse;
  className?: string;
};

const PLATFORM_LABELS: Record<Platform, string> = {
  github: "GitHub",
  huggingface: "Hugging Face",
  producthunt: "Product Hunt",
  hackernews: "Hacker News",
  x: "X",
  xiaohongshu: "小红书",
};

export function KeywordChips({ data, className }: KeywordChipsProps) {
  const rows = (["github", "huggingface", "producthunt", "hackernews", "x"] as Platform[])
    .filter((platform) => !data.sourceDisabled.includes(platform))
    .map((platform) => ({
      platform,
      chips: data.translations[platform] ?? [],
    }))
    .filter((row) => row.chips.length > 0);

  if (rows.length === 0) {
    return null;
  }

  return (
    <section className={cn("space-y-3", className)}>
      {rows.map((row) => (
        <div key={row.platform} className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-ink-3">{PLATFORM_LABELS[row.platform]}</span>
          {row.chips.map((chip) => (
            <span
              key={`${row.platform}-${chip}`}
              className="rounded bg-accent-soft px-3 py-1 text-xs text-accent"
            >
              {chip}
            </span>
          ))}
        </div>
      ))}
    </section>
  );
}
