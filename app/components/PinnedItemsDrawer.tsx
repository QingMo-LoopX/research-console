"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Loader2 } from "lucide-react";
import { toast } from "sonner";

import type { PinnedItem } from "@/components/hooks/usePinnedItems";
import { filterItems, EMPTY_MESSAGES, getTagGroups, PLATFORM_BADGE_CLASSES, PLATFORM_LABELS, sourceQueryLabel, type DrawerTab, type PinExportFilter } from "@/components/pinned-items-drawer.helpers";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/components/cn";

interface PinnedItemsDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pinned: PinnedItem[];
  tried: PinnedItem[];
  onMarkTried: (id: string) => Promise<void>;
  onRestoreToTry: (id: string) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onRepin: (item: PinnedItem) => Promise<void>;
  onExport: (filter?: PinExportFilter) => Promise<string | null>;
}

type FilterState = { query: string; tags: string[]; expanded: boolean };

export function PinnedItemsDrawer({ open, onOpenChange, pinned, tried, onMarkTried, onRestoreToTry, onRemove, onRepin, onExport }: PinnedItemsDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>("pinned");
  const [filters, setFilters] = useState<Record<DrawerTab, FilterState>>({ pinned: { query: "", tags: [], expanded: false }, tried: { query: "", tags: [], expanded: false } });
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [exporting, setExporting] = useState(false);
  const pinnedRef = useRef(pinned);
  const triedRef = useRef(tried);
  const items = tab === "pinned" ? pinned : tried;
  const filter = filters[tab];
  const tags = getTagGroups(items);
  const visibleTags = filter.expanded ? tags : tags.slice(0, 10);
  const filtered = filterItems(items, filter.query, filter.tags);

  useEffect(() => {
    pinnedRef.current = pinned;
    triedRef.current = tried;
  }, [pinned, tried]);

  function patchFilter(next: Partial<FilterState>) {
    setFilters((current) => ({ ...current, [tab]: { ...current[tab], ...next } }));
  }

  async function withBusy(id: string, task: () => Promise<void>) {
    setBusyIds((current) => ({ ...current, [id]: true }));
    try {
      await task();
    } finally {
      setBusyIds((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
    }
  }

  async function handleExport() {
    setExporting(true);
    try {
      const path = await onExport({ status: tab === "pinned" ? "to-try" : "tried" });
      if (path) toast.success(`已导出到 ${path}`);
    } finally {
      setExporting(false);
    }
  }

  function toggleTag(tag: string) {
    const next = filter.tags.includes(tag) ? filter.tags.filter((value) => value !== tag) : [...filter.tags, tag];
    patchFilter({ tags: next });
  }

  async function handleRemove(item: PinnedItem, from: DrawerTab) {
    await withBusy(item.id, async () => {
      const removal = onRemove(item.id);
      toast.success("已从 Pin 清单移除", {
        duration: 5_000,
        action: {
          label: "撤销",
          onClick: () => {
            void removal.finally(() => withBusy(item.id, async () => {
              const exists = pinnedRef.current.some((entry) => entry.id === item.id) || triedRef.current.some((entry) => entry.id === item.id);
              if (exists) return;
              await onRepin(item);
              if (from === "tried") await onMarkTried(item.id);
            }));
          },
        },
      });
      await removal;
    });
  }

  return (
    <Sheet open={open} onOpenChange={(nextOpen) => onOpenChange(nextOpen)}>
      <SheetContent side="right" className="w-screen p-0 lg:w-[min(480px,90vw)]">
        <SheetHeader><SheetTitle>我的 Pin 清单</SheetTitle></SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col px-6 pb-6">
          <Tabs value={tab} onValueChange={(value) => setTab(value as DrawerTab)} className="mt-4 flex min-h-0 flex-1 flex-col">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="pinned">📌 待试 ({pinned.length})</TabsTrigger>
              <TabsTrigger value="tried">🏆 已试 ({tried.length})</TabsTrigger>
            </TabsList>
            <div className="mt-4 space-y-4">
              <Input placeholder="搜索标题或摘要..." value={filter.query} onChange={(event) => patchFilter({ query: event.target.value })} className="h-12 rounded-xl bg-bg-raised text-ink placeholder:text-ink-4" />
              {tags.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {visibleTags.map(({ tag }) => <button key={tag} type="button" onClick={() => toggleTag(tag)} className={cn("rounded-full px-4 py-1.5 text-sm transition", filter.tags.includes(tag) ? "bg-accent text-accent-ink" : "bg-bg-sunk text-ink-2 hover:bg-accent-soft")}>{tag}</button>)}
                  {tags.length > 10 ? <button type="button" onClick={() => patchFilter({ expanded: !filter.expanded })} className="rounded-full bg-bg-sunk px-4 py-1.5 text-sm text-ink-3 transition hover:bg-accent-soft">{filter.expanded ? "收起 ▲" : "更多 ▼"}</button> : null}
                </div>
              ) : null}
              <div className="flex justify-end">
                <button type="button" onClick={() => void handleExport()} disabled={exporting} className="inline-flex h-11 items-center justify-center rounded-full bg-accent px-5 text-sm font-medium text-accent-ink transition hover:bg-accent/95 disabled:cursor-wait disabled:opacity-60">{exporting ? <><Loader2 className="mr-2 size-4 animate-spin" />导出中...</> : "⬇ 导出 markdown"}</button>
              </div>
            </div>
            <TabsContent value="pinned" className="mt-4 min-h-0 flex-1 overflow-y-auto"><DrawerList items={filtered} emptyMessage={EMPTY_MESSAGES.pinned} actionLabel="🏆 标已试" onAction={(id) => withBusy(id, async () => onMarkTried(id))} onRemove={(item) => handleRemove(item, "pinned")} busyIds={busyIds} /></TabsContent>
            <TabsContent value="tried" className="mt-4 min-h-0 flex-1 overflow-y-auto"><DrawerList items={filtered} emptyMessage={EMPTY_MESSAGES.tried} actionLabel="↩ 还原待试" onAction={(id) => withBusy(id, async () => onRestoreToTry(id))} onRemove={(item) => handleRemove(item, "tried")} busyIds={busyIds} /></TabsContent>
          </Tabs>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function DrawerList({ items, emptyMessage, actionLabel, onAction, onRemove, busyIds }: { items: PinnedItem[]; emptyMessage: string; actionLabel: string; onAction: (id: string) => void; onRemove: (item: PinnedItem) => void; busyIds: Record<string, boolean> }) {
  if (items.length === 0) return <div className="rounded-2xl bg-bg-sunk p-5 text-sm leading-6 text-ink-3">{emptyMessage}</div>;
  return <div className="space-y-3">{items.map((item) => <article key={item.id} className="rounded-2xl bg-bg-sunk p-4"><div className="flex items-start gap-3"><span className={cn("shrink-0 rounded-full px-3 py-1 text-xs font-medium", PLATFORM_BADGE_CLASSES[item.platform])}>{PLATFORM_LABELS[item.platform]}</span><div className="min-w-0 flex-1"><div className="flex items-start gap-2"><h3 className="min-w-0 flex-1 text-sm font-semibold leading-6 text-ink">{item.title}</h3><a href={item.url} target="_blank" rel="noreferrer" className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-line bg-bg-raised text-ink-3 transition hover:bg-accent-soft" aria-label={`打开 ${item.title}`}><ArrowUpRight className="size-4" /></a></div>{item.summary ? <p className="mt-2 text-sm leading-6 text-ink-2">{item.summary_zh ?? item.summary}</p> : null}{item.tags.length > 0 ? <div className="mt-3 flex flex-wrap gap-2">{item.tags.map((tag) => <span key={`${item.id}-${tag}`} className="rounded-full bg-bg-raised px-3 py-1 text-xs text-ink-3">{tag}</span>)}</div> : null}<p className="mt-3 text-xs text-ink-3">从「{sourceQueryLabel(item.source_query)}」搜到于 {item.source_date}</p></div></div><div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={() => onAction(item.id)} disabled={busyIds[item.id]} className="inline-flex h-9 items-center justify-center rounded-full bg-accent px-4 text-sm font-medium text-accent-ink transition hover:bg-accent/95 disabled:cursor-wait disabled:opacity-60">{actionLabel}</button><button type="button" onClick={() => onRemove(item)} disabled={busyIds[item.id]} className="inline-flex h-9 items-center justify-center rounded-full border border-line bg-bg-raised px-4 text-sm font-medium text-ink-2 transition hover:bg-accent-soft disabled:cursor-wait disabled:opacity-60">🗑 取消 Pin</button></div></article>)}</div>;
}
