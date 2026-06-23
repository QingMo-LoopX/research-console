"use client";

import { Loader2 } from "lucide-react";

import { cn } from "@/components/cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type ResearchFormProps = {
  query: string;
  onQueryChange: (query: string) => void;
  onSubmit: (query: string) => void | Promise<void>;
  loading: boolean;
  buttonText: string;
  className?: string;
};

export function ResearchForm({
  query,
  onQueryChange,
  onSubmit,
  loading,
  buttonText,
  className,
}: ResearchFormProps) {
  const trimmedQuery = query.trim();
  const disabled = loading || !trimmedQuery;

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) {
      return;
    }

    void onSubmit(trimmedQuery);
  }

  return (
    <div className={className}>
      <form className="flex flex-col gap-3 lg:flex-row" onSubmit={handleSubmit}>
        <Input
          value={query}
          onChange={(event) => onQueryChange(event.currentTarget.value)}
          placeholder="输入中文需求，例如：帮我找 AI research agent console"
          disabled={loading}
          className="h-12 rounded-xl border-line bg-bg-raised px-4 text-base text-ink placeholder:text-ink-4 focus-visible:border-accent-line focus-visible:ring-0 disabled:bg-bg-sunk disabled:text-ink-4"
        />
        <Button
          type="submit"
          disabled={disabled}
          className={cn(
            "h-11 rounded-full px-6",
            disabled
              ? "border border-line bg-bg-sunk text-ink-4 hover:bg-bg-sunk"
              : "bg-accent text-accent-ink hover:bg-accent/95",
          )}
        >
          {loading ? <Loader2 className="animate-spin" /> : null}
          <span>{loading ? "调研中…" : buttonText}</span>
        </Button>
      </form>
    </div>
  );
}
