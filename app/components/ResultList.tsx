"use client";

import { cn } from "@/components/cn";
import type { Platform, Result, ResultLayer } from "@/lib/shared/types";

import { ResultCard } from "@/components/ResultCard";

export interface ResultListProps {
  results: Result[];
  activePlatform: "all" | Platform;
  sortBy: "metric" | "time";
  pinnedIdSet: Set<string>;
  onToggleItemPin: (result: Result) => void | Promise<void>;
  emptyMessage?: string;
  className?: string;
}

function sortResults(results: Result[], sortBy: "metric" | "time"): Result[] {
  const next = [...results];

  if (sortBy === "time") {
    return next.sort((left, right) => {
      const leftTime = left.timestamp ? Date.parse(left.timestamp) : 0;
      const rightTime = right.timestamp ? Date.parse(right.timestamp) : 0;
      return rightTime - leftTime;
    });
  }

  return next.sort((left, right) => (right.metrics[0]?.value ?? 0) - (left.metrics[0]?.value ?? 0));
}

const LAYER_ORDER: ResultLayer[] = ["direct", "workflow", "adjacent", "other"];
const LAYER_META: Record<ResultLayer, { title: string; description: string }> = {
  direct: {
    title: "直接 PRD 工具",
    description: "主要用途就是生成、编写或管理 PRD。",
  },
  workflow: {
    title: "工作流 / 模板 / Agent",
    description: "把 PRD 作为更大工作流的一环，通常连着 prompt、agent、tech design 或 MVP 执行。",
  },
  adjacent: {
    title: "邻近文档 / 需求方法",
    description: "偏需求管理、规格说明、文档方法论，与 PRD 相关但不是直接 PRD 生成器。",
  },
  other: {
    title: "其他相关",
    description: "有相关信号，但不适合放进前三层。",
  },
};

export function ResultList({
  results,
  activePlatform,
  sortBy,
  pinnedIdSet,
  onToggleItemPin,
  emptyMessage,
  className,
}: ResultListProps) {
  const filtered = activePlatform === "all"
    ? results
    : results.filter((result) => result.platform === activePlatform);
  const sorted = sortResults(filtered, sortBy);
  const hasLayeredResults = sorted.some((result) => Boolean(result.layer));
  const grouped = LAYER_ORDER
    .map((layer) => ({
      layer,
      results: sorted.filter((result) => (result.layer ?? "other") === layer),
    }))
    .filter((group) => group.results.length > 0);

  if (sorted.length === 0) {
    return (
      <div className={cn("rounded-2xl border border-line-soft bg-bg-raised px-6 py-8 text-sm text-ink-3", className)}>
        {emptyMessage || "暂无结果"}
      </div>
    );
  }

  if (!hasLayeredResults) {
    return (
      <section className={cn("space-y-3", className)}>
        {sorted.map((result) => (
          <ResultCard
            key={result.id}
            result={result}
            itemPinned={pinnedIdSet.has(result.id)}
            onToggleItemPin={() => onToggleItemPin(result)}
          />
        ))}
      </section>
    );
  }

  return (
    <section className={cn("space-y-8", className)}>
      {grouped.map((group) => (
        <section key={group.layer} className="space-y-3">
          <header className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[20px] font-semibold text-ink">{LAYER_META[group.layer].title}</h2>
              <span className="rounded-full bg-bg-sunk px-3 py-1 text-xs text-ink-3">
                {group.results.length}
              </span>
            </div>
            <p className="text-sm text-ink-3">{LAYER_META[group.layer].description}</p>
          </header>
          <div className="space-y-3">
            {group.results.map((result) => (
              <ResultCard
                key={result.id}
                result={result}
                itemPinned={pinnedIdSet.has(result.id)}
                onToggleItemPin={() => onToggleItemPin(result)}
              />
            ))}
          </div>
        </section>
      ))}
    </section>
  );
}
