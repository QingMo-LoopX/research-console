"use client";

import { cn } from "@/components/cn";
import type { Platform } from "@/lib/shared/types";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type FilterBarProps = {
  enabledSources: Platform[];
  activePlatform: "all" | Platform;
  onPlatformChange: (platform: "all" | Platform) => void;
  sortBy: "metric" | "time";
  onSortChange: (value: "metric" | "time") => void;
  disabled?: boolean;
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

export function FilterBar({
  enabledSources,
  activePlatform,
  onPlatformChange,
  sortBy,
  onSortChange,
  disabled = false,
  className,
}: FilterBarProps) {
  if (enabledSources.length === 1) {
    return null;
  }

  return (
    <section className={cn("flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between", className)}>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onPlatformChange("all")}
          className={cn(
            "rounded-full px-4 py-1.5 text-sm transition disabled:opacity-50",
            activePlatform === "all"
              ? "bg-accent text-accent-ink"
              : "bg-bg-sunk text-ink-2",
          )}
        >
          全部
        </button>
        {enabledSources.map((platform) => (
          <button
            key={platform}
            type="button"
            disabled={disabled}
            onClick={() => onPlatformChange(platform)}
            className={cn(
              "rounded-full px-4 py-1.5 text-sm transition disabled:opacity-50",
              activePlatform === platform
                ? "bg-accent text-accent-ink"
                : "bg-bg-sunk text-ink-2",
            )}
          >
            {PLATFORM_LABELS[platform]}
          </button>
        ))}
      </div>

      <Select
        value={sortBy}
        onValueChange={(value) => onSortChange(value as "metric" | "time")}
        disabled={disabled}
      >
        <SelectTrigger className="h-11 min-w-40 rounded-xl border-line bg-bg-raised px-4 text-ink focus-visible:border-accent-line focus-visible:ring-0">
          <SelectValue placeholder="排序方式" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="metric">按主指标排序</SelectItem>
          <SelectItem value="time">按时间排序</SelectItem>
        </SelectContent>
      </Select>
    </section>
  );
}
