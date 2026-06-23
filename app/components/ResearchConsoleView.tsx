"use client";

import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { ArchiveFootnote } from "@/components/ArchiveFootnote";
import { ArchiveRow } from "@/components/ArchiveRow";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/ErrorBanner";
import { FilterBar } from "@/components/FilterBar";
import { KeywordChips } from "@/components/KeywordChips";
import { MetricStrip } from "@/components/MetricStrip";
import { PinnedItemsDrawer } from "@/components/PinnedItemsDrawer";
import { PinRelatedHint } from "@/components/PinRelatedHint";
import { ResearchForm } from "@/components/ResearchForm";
import { ResultList } from "@/components/ResultList";
import { cn } from "@/components/cn";
import { usePinnedItems } from "@/components/hooks/usePinnedItems";
import { findRelatedPins } from "@/lib/shared/findRelatedPins";
import type { Platform, ResearchMode, ResearchResponse, Result } from "@/lib/shared/types";

const SUPPORTED_PLATFORMS: Platform[] = ["github", "huggingface", "producthunt", "hackernews", "x"];
const IDEMPOTENT_WINDOW_MS = 5 * 60_000;
const DISCOVERY_SESSION_CACHE_KEY = "research-console:daily-discovery:last-success";

type RunOptions = {
  limit?: number;
  mode?: ResearchMode;
};

type ResearchConsoleViewProps = {
  title: string;
  defaultQuery: string;
  activePage: "discovery" | "research";
  autoRun?: boolean;
  defaultLimit?: number;
  defaultMode?: ResearchMode;
  showSearchForm?: boolean;
  description?: string;
};

function isAbortError(error: unknown): boolean {
  return (error instanceof DOMException || error instanceof Error) && error.name === "AbortError";
}

function buildEmptyState(data: ResearchResponse): string {
  const github = data.translations.github.join(", ") || "-";
  const x = data.translations.x.join(", ") || "-";
  return `未找到匹配结果，建议换关键词（已翻译：github=[${github}], x=[${x}]）`;
}

function toPinnedItem(result: Result, sourceQuery: string) {
  return {
    id: result.id,
    platform: result.platform,
    title: result.title,
    url: result.url,
    summary: result.summary,
    summary_zh: result.summary_zh,
    tags: result.tags,
    source_query: sourceQuery,
    source_date: new Date().toISOString().slice(0, 10),
  };
}

function readDiscoverySessionCache(): ResearchResponse | null {
  try {
    const raw = window.sessionStorage.getItem(DISCOVERY_SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ResearchResponse;
    return Array.isArray(parsed.results) && parsed.results.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeDiscoverySessionCache(response: ResearchResponse): void {
  if (response.results.length === 0) return;
  try {
    window.sessionStorage.setItem(DISCOVERY_SESSION_CACHE_KEY, JSON.stringify(response));
  } catch {
    // sessionStorage is a best-effort UI cache only.
  }
}

function PageNav({ activePage }: { activePage: "discovery" | "research" }) {
  const items = [
    { key: "discovery" as const, href: "/", label: "每日发现" },
    { key: "research" as const, href: "/research", label: "主动调研" },
  ];

  return (
    <nav className="flex flex-wrap gap-2">
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          className={cn(
            "rounded-full px-4 py-1.5 text-sm transition",
            activePage === item.key ? "bg-accent text-accent-ink" : "bg-bg-sunk text-ink-2 hover:bg-accent-soft",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

export function ResearchConsoleView({
  title,
  defaultQuery,
  activePage,
  autoRun = false,
  defaultLimit,
  defaultMode = "default",
  showSearchForm = true,
  description,
}: ResearchConsoleViewProps) {
  const [query, setQuery] = useState(defaultQuery);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<ResearchResponse | null>(null);
  const [archivePath, setArchivePath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [activePlatform, setActivePlatform] = useState<"all" | Platform>("all");
  const [sortBy, setSortBy] = useState<"metric" | "time">("metric");
  const [lastQuery, setLastQuery] = useState<string>("");
  const [lastTime, setLastTime] = useState<number>(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const didAutoRunRef = useRef(false);
  const { pinned, tried, pinnedIdSet, togglePin, markTried, restoreToTry, unpin, exportMd } = usePinnedItems();

  useEffect(() => {
    function handleKeydown(event: KeyboardEvent) {
      if (event.key === "Escape") abortRef.current?.abort();
    }
    window.addEventListener("keydown", handleKeydown);
    return () => {
      window.removeEventListener("keydown", handleKeydown);
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!pinError) return;
    const timer = window.setTimeout(() => setPinError(null), 3_000);
    return () => window.clearTimeout(timer);
  }, [pinError]);

  useEffect(() => {
    if (showSearchForm) return;
    const cached = readDiscoverySessionCache();
    if (!cached) return;
    setData(cached);
    setArchivePath(cached.archivePath);
    setLastQuery(cached.query);
    setLastTime(Date.now());
  }, [showSearchForm]);

  async function run(nextQuery: string, options: RunOptions = {}) {
    const trimmedQuery = nextQuery.trim();
    if (!trimmedQuery || loading) return;
    abortRef.current?.abort();
    const abortController = new AbortController();
    abortRef.current = abortController;

    setLoading(true);
    setError(null);
    setPinError(null);
    if (showSearchForm) {
      setData(null);
      setArchivePath(null);
    }
    setActivePlatform("all");

    try {
      const response = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: trimmedQuery, limit: options.limit, mode: options.mode }),
        signal: abortController.signal,
      });
      const payload = (await response.json()) as ResearchResponse | { error?: string };
      if (!response.ok) {
        const message = "error" in payload ? payload.error : undefined;
        throw new Error(message || "调研请求失败");
      }
      const nextData = payload as ResearchResponse;
      setData(nextData);
      setArchivePath(nextData.archivePath);
      setLastQuery(trimmedQuery);
      setLastTime(Date.now());
      if (!showSearchForm) {
        writeDiscoverySessionCache(nextData);
      }
    } catch (fetchError) {
      if (abortController.signal.aborted || isAbortError(fetchError)) return;
      setError(fetchError instanceof Error ? fetchError.message : "调研请求失败");
    } finally {
      if (abortRef.current === abortController) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    if (!autoRun || didAutoRunRef.current) return;
    didAutoRunRef.current = true;
    void run(defaultQuery, { limit: defaultLimit, mode: defaultMode });
  }, [autoRun, defaultLimit, defaultMode, defaultQuery]);

  const enabledSources = data ? SUPPORTED_PLATFORMS.filter((platform) => !data.sourceDisabled.includes(platform)) : [];
  const allEnabledSourcesFailed = Boolean(
    data && enabledSources.length > 0 && enabledSources.every((platform) => Boolean(data.sourceErrors[platform])),
  );
  const combinedSourceError = data ? enabledSources.map((platform) => data.sourceErrors[platform]).filter(Boolean).join("；") : "";
  const isIdempotent = query.trim() === lastQuery && Date.now() - lastTime < IDEMPOTENT_WINDOW_MS;
  const rerunHint = showSearchForm ? "每次都会重新搜索平台；仅关键词翻译 24h 缓存" : "";

  return (
    <main className="max-w-[1200px] mx-auto px-4 lg:px-8 py-10">
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-[32px] font-bold text-ink">{title}</h1>
          {description ? <p className="mt-1 text-sm text-ink-3">{description}</p> : null}
        </div>
        <PageNav activePage={activePage} />
      </div>

      {showSearchForm ? (
        <ResearchForm query={query} onQueryChange={setQuery} onSubmit={run} loading={loading} buttonText={isIdempotent ? "再搜一次" : "开始调研"} />
      ) : (
        <Button
          type="button"
          onClick={() => void run(defaultQuery, { limit: defaultLimit, mode: defaultMode })}
          disabled={loading}
          className="h-11 rounded-full bg-accent px-6 text-accent-ink hover:bg-accent/95 disabled:border disabled:border-line disabled:bg-bg-sunk disabled:text-ink-4"
        >
          <RefreshCw className={cn("size-4", loading && "animate-spin")} />
          <span>{loading ? "刷新中…" : "刷新今日榜"}</span>
        </Button>
      )}

      {isIdempotent && rerunHint ? <p className="mt-1 text-xs text-ink-3">{rerunHint}</p> : null}
      {error ? <ErrorBanner className="mt-6" msg={error} /> : null}
      {pinError ? <div className="mt-6 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700">{pinError}</div> : null}
      {!error && allEnabledSourcesFailed && combinedSourceError ? <ErrorBanner className="mt-6" msg={combinedSourceError} /> : null}
      {data ? (
        <>
          <section className="mt-8">
            <MetricStrip data={data} />
            <ArchiveRow
              className="mt-3"
              archivePath={archivePath}
              pinCount={pinned.length + tried.length}
              onOpenDrawer={() => setDrawerOpen(true)}
              onPinned={(newPath) => { setArchivePath(newPath); setPinError(null); }}
              onError={(message) => setPinError(`Pin 失败：${message}，请重试`)}
            />
          </section>
          {showSearchForm ? <KeywordChips className="mt-6" data={data} /> : null}
          <PinRelatedHint
            className="mt-6"
            related={findRelatedPins(data.query, data.translations, pinned, tried)}
            onOpenDrawer={() => setDrawerOpen(true)}
          />
          <FilterBar className="mt-8" enabledSources={enabledSources} activePlatform={activePlatform} onPlatformChange={setActivePlatform} sortBy={sortBy} onSortChange={setSortBy} disabled={loading} />
          <ResultList
            className="mt-6"
            results={data.results}
            activePlatform={activePlatform}
            sortBy={sortBy}
            pinnedIdSet={pinnedIdSet}
            onToggleItemPin={(result) => togglePin(toPinnedItem(result, data.query))}
            emptyMessage={buildEmptyState(data)}
          />
          <ArchiveFootnote className="mt-10" elapsedMs={data.elapsedMs} path={archivePath} />
          <PinnedItemsDrawer
            open={drawerOpen}
            onOpenChange={setDrawerOpen}
            pinned={pinned}
            tried={tried}
            onMarkTried={markTried}
            onRestoreToTry={restoreToTry}
            onRemove={unpin}
            onRepin={togglePin}
            onExport={exportMd}
          />
        </>
      ) : null}
      {loading ? <div className="fixed bottom-6 left-1/2 -translate-x-1/2 text-xs text-ink-3">按 Esc 可取消</div> : null}
      <div className="md:hidden fixed inset-0 z-50 flex items-center justify-center bg-bg px-6 text-center text-sm text-ink-3">请在宽屏 (≥768px) 使用 research-console</div>
    </main>
  );
}
