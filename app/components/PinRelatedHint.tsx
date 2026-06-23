"use client";

import { useEffect, useState } from "react";
import { Lightbulb } from "lucide-react";

import { cn } from "@/components/cn";
import type { RelatedPin } from "@/lib/shared/findRelatedPins";
import type { Platform } from "@/lib/shared/types";

interface PinRelatedHintProps {
  related: RelatedPin[];
  onOpenDrawer: () => void;
  className?: string;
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

export function PinRelatedHint({ related, onOpenDrawer, className }: PinRelatedHintProps) {
  // PRD §6.3 UX M3：N ∈ [1,2] 默认展开；N ≥ 3 默认折叠
  const [expanded, setExpanded] = useState(related.length <= 2);

  // related 内容变更（重新搜索）后，按 N 数量重置展开态
  useEffect(() => {
    setExpanded(related.length <= 2);
  }, [related.length]);

  if (related.length === 0) return null;

  return (
    <section className={cn("rounded-2xl border border-line-soft bg-bg-sunk p-4", className)}>
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 text-left"
        aria-expanded={expanded}
      >
        <span className="inline-flex items-center gap-2 text-sm font-medium text-ink-2">
          <Lightbulb className="size-4 text-accent" />
          你之前 Pin 过 {related.length} 条相关
        </span>
        <span className="text-xs text-ink-3">{expanded ? "收起 ▲" : "展开 ▼"}</span>
      </button>
      {expanded ? (
        <div className="mt-3 space-y-2">
          <ul className="space-y-2">
            {related.map(({ pin, fromTried }) => (
              <li key={pin.id} className="flex items-center gap-2 text-sm leading-6 text-ink-2">
                <span
                  className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", PLATFORM_BADGE_CLASSES[pin.platform])}
                >
                  {PLATFORM_LABELS[pin.platform]}
                </span>
                <a
                  href={pin.url || "#"}
                  target="_blank"
                  rel="noreferrer"
                  className="min-w-0 flex-1 truncate font-medium text-ink hover:underline"
                  title={pin.title}
                >
                  {pin.title}
                </a>
                <span className="shrink-0 text-xs text-ink-3">
                  {fromTried ? "🏆 你之前试过" : "📌 待试"} · 从「{pin.source_query || "(未知)"}」搜到于 {pin.source_date}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onOpenDrawer}
              className="text-sm text-accent hover:underline"
            >
              查看全部 Pin →
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
