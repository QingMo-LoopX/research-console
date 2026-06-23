"use client";

import { Check, Loader2, Pin } from "lucide-react";
import { useState } from "react";

import { cn } from "@/components/cn";

type SessionPinButtonProps = {
  archivePath: string | null;
  onPinned: (newArchivePath: string) => void;
  onError: (message: string) => void;
  className?: string;
};

type PinApiPayload = {
  archivePath?: unknown;
  error?: unknown;
};

async function readPayload(response: Response): Promise<PinApiPayload> {
  try {
    const payload = await response.json() as unknown;
    return typeof payload === "object" && payload !== null ? payload : {};
  } catch {
    return {};
  }
}

export function SessionPinButton({
  archivePath,
  onPinned,
  onError,
  className,
}: SessionPinButtonProps) {
  const [pending, setPending] = useState(false);

  if (!archivePath) {
    return (
      <span title="本次搜索尚未落盘，无法 Pin">
        <button
          type="button"
          disabled
          className={cn(
            "inline-flex size-8 items-center justify-center rounded-full border border-accent-line bg-bg-raised text-ink-4",
            className,
          )}
          aria-label="本次搜索尚未落盘，无法 Pin"
        >
          <Pin className="size-4" />
        </button>
      </span>
    );
  }

  const basename = archivePath.split(/[/\\]/).at(-1) ?? "";
  const isPinned = basename.startsWith("📌-");

  async function handleClick() {
    if (pending) {
      return;
    }

    setPending(true);
    try {
      const response = await fetch("/api/archive/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ basename, pinned: !isPinned }),
      });
      const payload = await readPayload(response);

      if (!response.ok) {
        throw new Error(typeof payload.error === "string" ? payload.error : "未知错误");
      }
      if (typeof payload.archivePath !== "string") {
        throw new Error("响应缺少 archivePath");
      }

      onPinned(payload.archivePath);
    } catch (error) {
      onError(error instanceof Error ? error.message : "未知错误");
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      disabled={pending}
      className={cn(
        "relative inline-flex size-8 items-center justify-center rounded-full border transition",
        isPinned
          ? "border-accent bg-accent text-accent-ink"
          : "border-accent-line bg-bg-raised text-accent hover:bg-accent-soft",
        pending && "cursor-wait opacity-60",
        className,
      )}
      aria-label={isPinned ? "已 Pin 本次搜索" : "Pin 本次搜索"}
      title={isPinned ? "📌 已 Pin 本次搜索" : "📌 Pin 本次搜索"}
    >
      {pending ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <>
          <Pin className={cn("size-4", isPinned && "fill-current")} />
          {isPinned ? <Check className="absolute right-0.5 top-0.5 size-2.5" /> : null}
        </>
      )}
    </button>
  );
}
