"use client";

import { AlertTriangle } from "lucide-react";

import { cn } from "@/components/cn";

type ErrorBannerProps = {
  msg: string;
  className?: string;
};

export function ErrorBanner({ msg, className }: ErrorBannerProps) {
  return (
    <div className={cn("flex items-start gap-3 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700", className)}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <p>{msg}</p>
    </div>
  );
}
