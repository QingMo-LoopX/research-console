"use client";

import {
  Eye,
  GitFork,
  Heart,
  MessageCircle,
  Repeat2,
  Star,
} from "lucide-react";

import { cn } from "@/components/cn";
import { ItemPinButton } from "@/components/ItemPinButton";
import type { Platform, Result, ResultLayer, ResultMetric } from "@/lib/shared/types";

export interface ResultCardProps {
  result: Result;
  itemPinned: boolean;
  onToggleItemPin: () => void;
}

const PLATFORM_LABELS: Record<Platform, string> = {
  github: "GitHub",
  huggingface: "Hugging Face",
  producthunt: "Product Hunt",
  hackernews: "Hacker News",
  x: "X",
  xiaohongshu: "小红书",
};

const PLATFORM_BADGE_CLASSES: Record<Platform, string> = {
  github: "bg-platform-github text-accent-ink",
  huggingface: "bg-accent text-accent-ink",
  producthunt: "bg-accent text-accent-ink",
  hackernews: "bg-platform-x text-accent-ink",
  x: "bg-platform-x text-accent-ink",
  xiaohongshu: "bg-accent text-accent-ink",
};

const LAYER_LABELS: Record<ResultLayer, string> = {
  direct: "直接 PRD 工具",
  workflow: "工作流 / 模板 / Agent",
  adjacent: "邻近文档 / 需求方法",
  other: "其他相关",
};

function formatMetricValue(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}m`;
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  return String(value);
}

function formatTimestamp(timestamp?: string): string | null {
  if (!timestamp) {
    return null;
  }

  const value = new Date(timestamp);
  if (Number.isNaN(value.getTime())) {
    return null;
  }

  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value);
}

function MetricIcon({ metric }: { metric: ResultMetric }) {
  const name = metric.icon?.toLowerCase();

  if (name === "star") {
    return <Star className="size-4" />;
  }
  if (name === "git-fork" || name === "fork" || name === "forks") {
    return <GitFork className="size-4" />;
  }
  if (name === "heart" || name === "likes") {
    return <Heart className="size-4" />;
  }
  if (name === "repeat" || name === "retweets") {
    return <Repeat2 className="size-4" />;
  }
  if (name === "eye" || name === "views") {
    return <Eye className="size-4" />;
  }

  return <MessageCircle className="size-4" />;
}

export function ResultCard({ result, itemPinned, onToggleItemPin }: ResultCardProps) {
  const formattedTimestamp = formatTimestamp(result.timestamp);

  return (
    <article className="rounded-2xl border border-line-soft bg-bg-raised p-6 transition hover:shadow-sm">
      <div className="flex flex-wrap items-center gap-3 text-sm text-ink-3">
        <span className={cn("rounded-full px-3 py-1 text-xs font-medium", PLATFORM_BADGE_CLASSES[result.platform])}>
          {PLATFORM_LABELS[result.platform]}
        </span>
        {result.layer ? (
          <span className="rounded-full border border-line px-3 py-1 text-xs font-medium text-ink-3">
            {LAYER_LABELS[result.layer]}
          </span>
        ) : null}
        {result.subtitle ? <span>{result.subtitle}</span> : null}
        {formattedTimestamp ? <span>{formattedTimestamp}</span> : null}
        <ItemPinButton pinned={itemPinned} onToggle={onToggleItemPin} className="ml-auto" />
      </div>

      <h2 className="mt-4 text-[20px] font-semibold text-ink">{result.title}</h2>

      {result.tags.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {result.tags.map((tag) => (
            <span key={tag} className="rounded-full bg-bg-sunk px-3 py-1 text-xs text-ink-3">
              {tag}
            </span>
          ))}
        </div>
      ) : null}

      {!result.insight ? <p className="mt-4 text-sm leading-6 text-ink-2">{result.summary}</p> : null}
      {!result.insight && result.summary_zh && (
        <p className="mt-2 text-sm font-semibold leading-6 text-ink">
          {result.summary_zh}
        </p>
      )}

      {result.insight ? (
        <div className="mt-4 space-y-2 rounded-2xl bg-bg-sunk px-4 py-3 text-sm leading-6 text-ink-2">
          <p><span className="font-semibold text-ink">信号：</span>{result.insight.signal}</p>
          <p><span className="font-semibold text-ink">为什么值得看：</span>{result.insight.reason}</p>
          <p><span className="font-semibold text-ink">判断：</span>{result.insight.verdict}</p>
        </div>
      ) : null}

      <div
        className={cn(
          "mt-5 flex items-center gap-4",
          result.metrics.length > 0 ? "justify-between" : "justify-end",
        )}
      >
        {result.metrics.length > 0 ? (
          <div className="flex flex-wrap items-center gap-5 text-sm text-ink-3">
            {result.metrics.map((metric) => (
              <span key={`${result.id}-${metric.label}`} className="flex items-center gap-1.5">
                <MetricIcon metric={metric} />
                <span>{formatMetricValue(metric.value)}</span>
              </span>
            ))}
          </div>
        ) : null}
        <div className="flex shrink-0 items-center gap-2">
          {result.discussionUrl ? (
            <a
              href={result.discussionUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center justify-center rounded-full border border-line bg-bg-raised px-4 text-sm font-medium text-ink-2 transition hover:bg-accent-soft"
            >
              讨论
            </a>
          ) : null}
          <a
            href={result.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center justify-center rounded-full bg-accent px-5 text-sm font-medium text-accent-ink transition hover:bg-accent/95"
          >
            打开
          </a>
        </div>
      </div>
    </article>
  );
}
