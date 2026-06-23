"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import type { Platform, Result } from "@/lib/shared/types";

const V1_5_KEY = "pinned_item_ids";
const V1_7_KEY = "pinned_item_ids_v2";
const MIGRATED_KEY = "migrated_v1_5_to_v1_7";
const MIGRATION_ERROR_KEY = "migration_errors_v1_5";

export interface PinnedItem {
  id: string;
  platform: Platform;
  title: string;
  url: string;
  summary: string;
  summary_zh?: string;
  tags: string[];
  source_query: string;
  source_date: string;
}

interface PinsResponse {
  pinned: PinnedItem[];
  tried: PinnedItem[];
}

interface PinExportFilter {
  status?: "to-try" | "tried";
  query?: string;
  tags?: string[];
}

type PinCache = { pinned: string[]; tried: string[] };
type TogglePinInput = Pick<Result, "id" | "platform" | "title" | "url" | "summary" | "summary_zh" | "tags"> & {
  source_query?: string;
  source_date?: string;
};

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function placeholder(id: string): PinnedItem {
  const [platform] = id.split(":");
  return {
    id,
    platform: platform as Platform,
    title: id,
    url: "",
    summary: "",
    tags: [],
    source_query: "(未知，迁移项)",
    source_date: today(),
  };
}

function readCache(): PinsResponse | null {
  try {
    const raw = localStorage.getItem(V1_7_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const { pinned, tried } = parsed as PinCache;
    if (!Array.isArray(pinned) || !Array.isArray(tried)) return null;
    return {
      pinned: pinned.filter((id): id is string => typeof id === "string").map(placeholder),
      tried: tried.filter((id): id is string => typeof id === "string").map(placeholder),
    };
  } catch {
    return null;
  }
}

function writeCache(pinned: PinnedItem[], tried: PinnedItem[]): void {
  try {
    localStorage.setItem(V1_7_KEY, JSON.stringify({
      pinned: pinned.map((item) => item.id),
      tried: tried.map((item) => item.id),
    }));
  } catch {
    // 仅视觉 cache，失败时不阻断主流程
  }
}

function normalizeItem(item: TogglePinInput): PinnedItem {
  return {
    id: item.id,
    platform: item.platform,
    title: item.title,
    url: item.url,
    summary: item.summary,
    summary_zh: item.summary_zh,
    tags: item.tags,
    source_query: item.source_query ?? "",
    source_date: item.source_date ?? today(),
  };
}

function upsert(items: PinnedItem[], item: PinnedItem): PinnedItem[] {
  const index = items.findIndex((entry) => entry.id === item.id);
  if (index < 0) return [...items, item];
  const next = [...items];
  next[index] = item;
  return next;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "服务端异常";
}

async function readPinsResponse(response: Response): Promise<PinsResponse> {
  const data = await response.json() as PinsResponse | { error?: string };
  if (!response.ok) {
    throw new Error("error" in data && data.error ? data.error : String(response.status));
  }
  return data as PinsResponse;
}

async function migrateIfNeeded(): Promise<boolean> {
  if (localStorage.getItem(MIGRATED_KEY)) return false;
  const raw = localStorage.getItem(V1_5_KEY);
  if (!raw) {
    localStorage.setItem(MIGRATED_KEY, "1");
    return false;
  }

  let ids: string[];
  try {
    const parsed = JSON.parse(raw) as unknown;
    ids = Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    localStorage.setItem(MIGRATED_KEY, "1");
    return false;
  }

  if (ids.length === 0) {
    localStorage.setItem(MIGRATED_KEY, "1");
    return false;
  }

  // v1.7.1 CR Major 2 修：迁移前先 GET 服务端，若两文件非空则跳过（避免占位覆盖完整数据）
  try {
    const probe = await fetch("/api/pin/items");
    if (probe.ok) {
      const existing = await probe.json() as { pinned?: unknown[]; tried?: unknown[] };
      const existingCount = (existing.pinned?.length ?? 0) + (existing.tried?.length ?? 0);
      if (existingCount > 0) {
        // 服务端已有数据（可能已迁移过或用户在其它浏览器 Pin 过），跳过迁移，仅清本地旧 key
        localStorage.removeItem(V1_5_KEY);
        localStorage.removeItem(MIGRATION_ERROR_KEY);
        localStorage.setItem(MIGRATED_KEY, "1");
        return false;
      }
    }
  } catch {
    // 探测失败 → 保守不迁移，保留 V1_5_KEY 待下次重试
    return false;
  }

  let migrated = 0;
  const failedIds: string[] = [];
  for (const id of ids) {
    const [platform] = id.split(":");
    try {
      const response = await fetch("/api/pin/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item: {
            id,
            platform,
            title: id,
            url: "",
            summary: "",
            tags: [],
            source_query: "(v1.5 迁移，信息不全)",
            source_date: today(),
          },
        }),
      });
      if (response.ok) migrated += 1;
      else failedIds.push(id);
    } catch {
      failedIds.push(id);
    }
  }

  if (failedIds.length === 0) {
    localStorage.removeItem(V1_5_KEY);
    localStorage.removeItem(MIGRATION_ERROR_KEY);
    localStorage.setItem(MIGRATED_KEY, "1");
    toast.info(`已把之前 Pin 过的 ${migrated} 条全部迁移到新存储；标题等信息不全可手动补或 Pin 新的`);
  } else {
    localStorage.setItem(MIGRATION_ERROR_KEY, JSON.stringify(failedIds));
    toast.warning(`已迁移 ${migrated}/${ids.length} 条；${failedIds.length} 条失败，原 localStorage 数据保留，下次刷新重试`);
  }
  return true;
}

export function usePinnedItems(): {
  pinned: PinnedItem[];
  tried: PinnedItem[];
  pinnedIdSet: Set<string>;
  togglePin: (item: TogglePinInput) => Promise<void>;
  markTried: (id: string) => Promise<void>;
  restoreToTry: (id: string) => Promise<void>;
  unpin: (id: string) => Promise<void>;
  exportMd: (filter?: PinExportFilter) => Promise<string | null>;
} {
  const [pinned, setPinned] = useState<PinnedItem[]>([]);
  const [tried, setTried] = useState<PinnedItem[]>([]);
  const pinnedRef = useRef<PinnedItem[]>([]);
  const triedRef = useRef<PinnedItem[]>([]);

  function applyState(nextPinned: PinnedItem[], nextTried: PinnedItem[]): void {
    pinnedRef.current = nextPinned;
    triedRef.current = nextTried;
    setPinned(() => nextPinned);
    setTried(() => nextTried);
    writeCache(nextPinned, nextTried);
  }

  const pinnedIdSet = useMemo(() => {
    const next = new Set<string>();
    for (const item of pinned) next.add(item.id);
    for (const item of tried) next.add(item.id);
    return next;
  }, [pinned, tried]);

  useEffect(() => {
    const cached = readCache();
    if (cached) {
      applyState(cached.pinned, cached.tried);
    }

    let cancelled = false;
    void (async () => {
      await migrateIfNeeded();
      try {
        const response = await fetch("/api/pin/items");
        const data = await readPinsResponse(response);
        if (!cancelled) applyState(data.pinned, data.tried);
      } catch {
        if (!cancelled) toast.error("Pin 清单加载失败，可能是服务端文件异常");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // v1.7.1 CR Major 1 修：局部补丁式 setState，不整份快照回滚
  // 每个 toggle 函数的回滚操作只撤销自己那一条的乐观变更；不影响并发其它请求的成功状态
  function patchState(mutator: (pinned: PinnedItem[], tried: PinnedItem[]) => { pinned: PinnedItem[]; tried: PinnedItem[] }): void {
    const next = mutator(pinnedRef.current, triedRef.current);
    pinnedRef.current = next.pinned;
    triedRef.current = next.tried;
    setPinned(() => next.pinned);
    setTried(() => next.tried);
    writeCache(next.pinned, next.tried);
  }

  async function togglePin(item: TogglePinInput): Promise<void> {
    if (pinnedRef.current.some((entry) => entry.id === item.id) || triedRef.current.some((entry) => entry.id === item.id)) {
      return await unpin(item.id);
    }
    const nextItem = normalizeItem(item);
    patchState((p, t) => ({
      pinned: upsert(p, nextItem),
      tried: t.filter((entry) => entry.id !== nextItem.id),
    }));
    try {
      const response = await fetch("/api/pin/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item: nextItem }),
      });
      const data = await readPinsResponse(response);
      applyState(data.pinned, data.tried);
    } catch (error) {
      // 只撤销自己这一条（保留并发其它请求的成功状态）
      patchState((p, t) => ({
        pinned: p.filter((entry) => entry.id !== nextItem.id),
        tried: t,
      }));
      toast.error(`Pin 失败：${getErrorMessage(error)}`);
    }
  }

  async function markTried(id: string): Promise<void> {
    const current = pinnedRef.current.find((item) => item.id === id);
    if (!current) {
      toast.error("item 不在待试清单");
      return;
    }
    patchState((p, t) => ({
      pinned: p.filter((item) => item.id !== id),
      tried: upsert(t, current),
    }));
    try {
      const response = await fetch("/api/pin/items/mark-tried", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const data = await readPinsResponse(response);
      applyState(data.pinned, data.tried);
    } catch (error) {
      // 只撤销这一条的移动：从 tried 拿回 pinned
      patchState((p, t) => ({
        pinned: upsert(p, current),
        tried: t.filter((item) => item.id !== id),
      }));
      toast.error(`标已试失败：${getErrorMessage(error)}`);
    }
  }

  async function restoreToTry(id: string): Promise<void> {
    const current = triedRef.current.find((item) => item.id === id);
    if (!current) {
      toast.error("item 不在已试归档");
      return;
    }
    patchState((p, t) => ({
      pinned: upsert(p, current),
      tried: t.filter((item) => item.id !== id),
    }));
    try {
      const response = await fetch("/api/pin/items/restore-to-try", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const data = await readPinsResponse(response);
      applyState(data.pinned, data.tried);
    } catch (error) {
      // 只撤销这一条：pinned 里移除 + tried 里补回
      patchState((p, t) => ({
        pinned: p.filter((item) => item.id !== id),
        tried: upsert(t, current),
      }));
      toast.error(`还原待试失败：${getErrorMessage(error)}`);
    }
  }

  async function unpin(id: string): Promise<void> {
    const pinnedItem = pinnedRef.current.find((item) => item.id === id);
    const triedItem = triedRef.current.find((item) => item.id === id);
    const from: "pinned" | "tried" | null = pinnedItem ? "pinned" : triedItem ? "tried" : null;
    if (!from) return;
    const removedItem = pinnedItem ?? triedItem!;

    patchState((p, t) => ({
      pinned: p.filter((item) => item.id !== id),
      tried: t.filter((item) => item.id !== id),
    }));
    try {
      const response = await fetch("/api/pin/items", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, from }),
      });
      const data = await readPinsResponse(response);
      applyState(data.pinned, data.tried);
    } catch (error) {
      // 只撤销这一条：把该条加回原来所在文件
      patchState((p, t) => from === "pinned"
        ? { pinned: upsert(p, removedItem), tried: t }
        : { pinned: p, tried: upsert(t, removedItem) },
      );
      toast.error(`取消 Pin 失败：${getErrorMessage(error)}`);
    }
  }

  async function exportMd(filter: PinExportFilter = {}): Promise<string | null> {
    try {
      const response = await fetch("/api/pin/items/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(filter),
      });
      const data = await response.json() as { path?: string; error?: string };
      if (!response.ok || !data.path) {
        throw new Error(data.error || String(response.status));
      }
      // v1.7.1 Minor: 成功 toast 由调用方（drawer.handleExport）负责，避免双弹
      return data.path;
    } catch (error) {
      toast.error(`导出失败：${getErrorMessage(error)}`);
      return null;
    }
  }

  return { pinned, tried, pinnedIdSet, togglePin, markTried, restoreToTry, unpin, exportMd };
}
