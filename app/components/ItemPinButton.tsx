"use client";

import { Pin } from "lucide-react";

import { cn } from "@/components/cn";

interface ItemPinButtonProps {
  pinned: boolean;
  onToggle: () => void;
  className?: string;
}

export function ItemPinButton({ pinned, onToggle, className }: ItemPinButtonProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={pinned}
      aria-label={pinned ? "已 Pin 这条结果" : "Pin 这条结果"}
      title={pinned ? "📌 已 Pin 这条结果" : "📌 Pin 这条结果"}
      className={cn(
        "relative inline-flex size-7 items-center justify-center rounded-full transition",
        pinned ? "bg-accent text-accent-ink" : "text-ink-3 hover:text-accent",
        className,
      )}
    >
      <Pin className={cn("size-4", pinned ? "fill-current" : null)} />
      {pinned ? (
        <span
          aria-hidden="true"
          className="absolute -right-1 -top-1 flex size-3 items-center justify-center rounded-full bg-accent text-[8px] leading-none text-accent-ink ring-1 ring-bg-raised"
        >
          ✓
        </span>
      ) : null}
    </button>
  );
}
