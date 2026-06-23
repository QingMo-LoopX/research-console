"use client";

import { AlertTriangle, Info } from "lucide-react";

import { cn } from "@/components/cn";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { Platform, ResearchResponse } from "@/lib/shared/types";

type MetricStripProps = {
  data: ResearchResponse;
  className?: string;
};

type SourceCardState =
  | { kind: "disabled"; text: string; hint: string }
  | { kind: "failed"; value: number; hint: string }
  | { kind: "ready"; value: number };

const PLATFORM_LABELS: Record<Platform, string> = {
  github: "GitHub",
  huggingface: "Hugging Face",
  producthunt: "Product Hunt",
  hackernews: "Hacker News",
  x: "X",
  xiaohongshu: "小红书",
};

const PLATFORM_ORDER: Platform[] = ["github", "huggingface", "producthunt", "hackernews", "x", "xiaohongshu"];
const VISIBLE_BY_DEFAULT = new Set<Platform>(["github", "huggingface", "producthunt", "hackernews", "x"]);

const DISABLED_HINTS: Partial<Record<Platform, string>> = {
  producthunt: "需要配置 PRODUCT_HUNT_TOKEN 后启用",
  x: "本版本未启用 X 源",
  xiaohongshu: "本版本未启用小红书源",
};

function getSourceState(data: ResearchResponse, platform: Platform): SourceCardState {
  if (data.sourceDisabled.includes(platform)) {
    return {
      kind: "disabled",
      text: "未启用",
      hint: DISABLED_HINTS[platform] ?? "本版本未启用",
    };
  }

  if (data.sourceErrors[platform]) {
    return {
      kind: "failed",
      value: 0,
      hint: data.sourceErrors[platform],
    };
  }

  return {
    kind: "ready",
    value: data.perSourceCount[platform] ?? 0,
  };
}

function SourceMetricCard({
  label,
  state,
}: {
  label: string;
  state: SourceCardState;
}) {
  return (
    <div
      className={cn(
        "min-h-[72px] rounded-xl border border-transparent bg-bg-sunk px-4 py-3",
        state.kind === "disabled" && "text-ink-4",
        state.kind === "failed" && "border-red-400 bg-bg-raised",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <p className={cn("truncate text-xs", state.kind === "disabled" ? "text-ink-4" : "text-ink-3")}>
          {label}
        </p>
        {state.kind === "disabled" ? (
          <Tooltip>
            <TooltipTrigger>
              <span className="inline-flex cursor-help">
                <Info className="size-3.5" />
              </span>
            </TooltipTrigger>
            <TooltipContent>{state.hint}</TooltipContent>
          </Tooltip>
        ) : null}
        {state.kind === "failed" ? (
          <Tooltip>
            <TooltipTrigger>
              <span className="inline-flex cursor-help">
                <AlertTriangle className="size-3.5 text-red-500" />
              </span>
            </TooltipTrigger>
            <TooltipContent>{state.hint}</TooltipContent>
          </Tooltip>
        ) : null}
      </div>
      <div className="mt-2 truncate text-[24px] font-semibold leading-none text-ink">
        {state.kind === "disabled" ? state.text : state.value}
      </div>
    </div>
  );
}

export function MetricStrip({ data, className }: MetricStripProps) {
  const sourceCards = PLATFORM_ORDER.filter((platform) => (
    VISIBLE_BY_DEFAULT.has(platform)
    || (data.perSourceCount[platform] ?? 0) > 0
    || data.sourceDisabled.includes(platform)
    || Boolean(data.sourceErrors[platform])
  ));

  return (
    <TooltipProvider>
      <section className={cn("grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6", className)}>
        <div className="min-h-[72px] rounded-xl bg-bg-sunk px-4 py-3">
          <p className="text-xs text-ink-3">总结果</p>
          <div className="mt-2 text-[24px] font-semibold leading-none text-ink">{data.results.length}</div>
        </div>

        {sourceCards.map((platform) => (
          <SourceMetricCard
            key={platform}
            label={PLATFORM_LABELS[platform]}
            state={getSourceState(data, platform)}
          />
        ))}
      </section>
    </TooltipProvider>
  );
}
