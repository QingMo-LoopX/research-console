"use client";

import { Copy } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/components/cn";
import { Button } from "@/components/ui/button";

type ArchiveFootnoteProps = {
  elapsedMs: number;
  path: string | null;
  className?: string;
};

function formatElapsed(elapsedMs: number): string {
  const seconds = elapsedMs / 1000;
  return `${seconds.toFixed(seconds >= 10 ? 0 : 1).replace(/\.0$/, "")}s`;
}

export function ArchiveFootnote({
  elapsedMs,
  path,
  className,
}: ArchiveFootnoteProps) {
  async function copyPath() {
    if (!path) {
      return;
    }

    await navigator.clipboard.writeText(path);
    toast.success("路径已复制");
  }

  return (
    <div className={cn("flex flex-col gap-3 text-sm text-ink-3 lg:flex-row lg:items-center lg:justify-between", className)}>
      <p className="break-all">
        调研耗时 {formatElapsed(elapsedMs)} · 已存档 {path ?? "存档失败"}
      </p>
      <Button
        type="button"
        variant="outline"
        onClick={() => void copyPath()}
        disabled={!path}
        className="h-10 rounded-full border-line bg-bg-raised px-4 text-ink hover:bg-bg-sunk"
      >
        <Copy className="size-4" />
        <span>复制路径</span>
      </Button>
    </div>
  );
}
