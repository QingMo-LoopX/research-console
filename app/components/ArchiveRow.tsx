"use client";

import { ListChecks } from "lucide-react";

import { cn } from "@/components/cn";
import { SessionPinButton } from "@/components/SessionPinButton";

interface ArchiveRowProps {
  archivePath: string | null;
  onPinned: (newPath: string) => void;
  onError: (message: string) => void;
  pinCount: number;
  onOpenDrawer: () => void;
  className?: string;
}

export function ArchiveRow({ archivePath, onPinned, onError, pinCount, onOpenDrawer, className }: ArchiveRowProps) {
  const archiveName = archivePath ? archivePath.split(/[/\\]/).at(-1) ?? archivePath : "未存档";

  return (
    <section className={cn("w-full rounded-2xl bg-bg-sunk p-5", className)}>
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-ink-3">已存档</p>
          <div className="mt-2 truncate text-lg font-semibold text-ink" title={archivePath ?? undefined}>
            {archiveName}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <SessionPinButton archivePath={archivePath} onPinned={onPinned} onError={onError} />
          <button
            type="button"
            onClick={onOpenDrawer}
            className="inline-flex size-8 items-center justify-center rounded-full border border-line text-ink-3 transition hover:bg-bg-sunk"
            aria-label="打开我的 Pin 清单"
            title={`我的 Pin 清单 (${pinCount})`}
          >
            <ListChecks className="size-4" />
          </button>
        </div>
      </div>
    </section>
  );
}
