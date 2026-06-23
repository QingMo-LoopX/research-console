import "server-only";

import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

import { resolveFinalPath } from "@/lib/archive";
import { config } from "@/lib/config";
import { log } from "@/lib/log";
import type { Platform } from "@/lib/shared/types";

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

interface PinFile {
  schema_version: 1;
  updated_at: string;
  count: number;
  items: PinnedItem[];
}

export interface PinsState {
  pinned: PinnedItem[];
  tried: PinnedItem[];
}

const EMPTY_FILE = (): PinFile => ({
  schema_version: 1,
  updated_at: new Date().toISOString(),
  count: 0,
  items: [],
});
const PINNED_FILENAME = "pinned-items.json";
const TRIED_FILENAME = "tried-items.json";
const ID_RE = /^(github|huggingface|producthunt|hackernews|x|xiaohongshu):.{1,200}$/;
const locks = new Map<string, Promise<unknown>>();

function pinnedPath(): string {
  return path.join(config.favoritesDir, PINNED_FILENAME);
}

function triedPath(): string {
  return path.join(config.favoritesDir, TRIED_FILENAME);
}

function lockOne<T>(filePath: string, task: () => Promise<T>): Promise<T> {
  const prev = locks.get(filePath) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chain = prev.then(() => current);
  locks.set(filePath, chain);
  return (async () => {
    try {
      await prev;
      return await task();
    } finally {
      release();
      if (locks.get(filePath) === chain) {
        locks.delete(filePath);
      }
    }
  })();
}

export async function withFileLock<T>(paths: string[], task: () => Promise<T>): Promise<T> {
  const sorted = [...new Set(paths)].sort();
  if (sorted.length === 0) return await task();
  if (sorted.length === 1) return await lockOne(sorted[0], task);
  return await lockOne(sorted[0], () => withFileLock(sorted.slice(1), task));
}

export function validateItemId(id: string): void {
  if (typeof id !== "string" || !ID_RE.test(id)) {
    throw new Error("id 非法（格式不匹配）");
  }
}

export function validateItem(raw: unknown): PinnedItem {
  if (!raw || typeof raw !== "object") throw new Error("item 非法");
  const it = raw as Record<string, unknown>;
  const id = String(it.id ?? "");
  validateItemId(id);
  if (typeof it.title !== "string" || typeof it.url !== "string") throw new Error("item 字段非法");
  const platform = id.split(":")[0] as Platform;
  if (typeof it.platform === "string" && it.platform !== platform) throw new Error("item 字段非法");
  return {
    id,
    platform,
    title: it.title as string,
    url: it.url as string,
    summary: typeof it.summary === "string" ? it.summary : "",
    summary_zh: typeof it.summary_zh === "string" ? it.summary_zh : undefined,
    tags: Array.isArray(it.tags) ? it.tags.filter((tag): tag is string => typeof tag === "string") : [],
    source_query: typeof it.source_query === "string" ? it.source_query : "",
    source_date: typeof it.source_date === "string" ? it.source_date : new Date().toISOString().slice(0, 10),
  };
}

export class ArchiveStubError extends Error {
  constructor(public filePath: string) {
    super(`Pin 文件可能是 iCloud 未下载的 stub: ${filePath}`);
    this.name = "ArchiveStubError";
  }
}

async function readFile(filePath: string): Promise<PinFile> {
  let text: string;
  try {
    text = await fs.readFile(filePath, "utf8");
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") return EMPTY_FILE();
    throw error;
  }
  try {
    return JSON.parse(text) as PinFile;
  } catch (error) {
    if (error instanceof SyntaxError) {
      log.warn("[pin] readFile SyntaxError, possibly .icloud stub:", filePath);
      throw new ArchiveStubError(filePath);
    }
    throw error;
  }
}

async function writeFile(filePath: string, content: PinFile): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  content.count = content.items.length;
  content.updated_at = new Date().toISOString();
  const tmpPath = `${filePath}.${randomUUID()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(content, null, 2), "utf8");
  await fs.rename(tmpPath, filePath);
}

function sortBySourceDate(items: PinnedItem[]): PinnedItem[] {
  return [...items].sort(
    (left, right) => Date.parse(right.source_date) - Date.parse(left.source_date),
  );
}

function matchItem(item: PinnedItem, filter: { query?: string; tags?: string[] }): boolean {
  const query = filter.query?.trim().toLowerCase();
  if (query) {
    const haystack = [item.title, item.summary, item.summary_zh ?? "", item.source_query, ...item.tags]
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(query)) return false;
  }
  const tags = filter.tags?.filter((tag) => tag.trim().length > 0).map((tag) => tag.toLowerCase()) ?? [];
  if (tags.length > 0) {
    const itemTags = new Set(item.tags.map((tag) => tag.toLowerCase()));
    if (!tags.every((tag) => itemTags.has(tag))) return false;
  }
  return true;
}

function renderSection(title: string, items: PinnedItem[]): string {
  const body = sortBySourceDate(items).map((item) => {
    const lines = [
      item.url ? `### [${item.title}](${item.url})` : `### ${item.title}`,
      `- 平台：${item.platform === "github" ? "GitHub" : item.platform === "huggingface" ? "Hugging Face" : item.platform === "producthunt" ? "Product Hunt" : item.platform === "hackernews" ? "Hacker News" : item.platform === "x" ? "X" : item.platform}`,
      `- Tags: ${item.tags.join(", ") || "-"}`,
      `- 从「${item.source_query || "(未知，迁移项)"}」搜到于 ${item.source_date}`,
    ];
    if (item.summary) lines.push(`- ${item.summary}`);
    if (item.summary_zh) lines.push(`- 中文摘要：${item.summary_zh}`);
    return lines.join("\n");
  });
  return [`## ${title} (${items.length})`, "", ...body].join("\n");
}

export async function readAll(): Promise<PinsState> {
  const [pinned, tried] = await Promise.all([readFile(pinnedPath()), readFile(triedPath())]);
  return { pinned: pinned.items, tried: tried.items };
}

export async function addPinned(item: PinnedItem): Promise<PinsState> {
  const nextItem = validateItem(item);
  return withFileLock([pinnedPath()], async () => {
    const file = await readFile(pinnedPath());
    const index = file.items.findIndex((entry) => entry.id === nextItem.id);
    if (index >= 0) file.items[index] = nextItem;
    else file.items.push(nextItem);
    await writeFile(pinnedPath(), file);
    const tried = await readFile(triedPath());
    return { pinned: file.items, tried: tried.items };
  });
}

export async function markTried(id: string): Promise<PinsState> {
  validateItemId(id);
  return withFileLock([pinnedPath(), triedPath()], async () => {
    const [pinned, tried] = await Promise.all([readFile(pinnedPath()), readFile(triedPath())]);
    const index = pinned.items.findIndex((item) => item.id === id);
    if (index < 0) throw new Error("item 不在待试清单");
    const [item] = pinned.items.splice(index, 1);
    const triedIndex = tried.items.findIndex((entry) => entry.id === id);
    if (triedIndex >= 0) tried.items[triedIndex] = item;
    else tried.items.push(item);
    await Promise.all([writeFile(pinnedPath(), pinned), writeFile(triedPath(), tried)]);
    return { pinned: pinned.items, tried: tried.items };
  });
}

export async function restoreToTry(id: string): Promise<PinsState> {
  validateItemId(id);
  return withFileLock([pinnedPath(), triedPath()], async () => {
    const [pinned, tried] = await Promise.all([readFile(pinnedPath()), readFile(triedPath())]);
    const index = tried.items.findIndex((item) => item.id === id);
    if (index < 0) throw new Error("item 不在已试归档");
    const [item] = tried.items.splice(index, 1);
    const pinnedIndex = pinned.items.findIndex((entry) => entry.id === id);
    if (pinnedIndex >= 0) pinned.items[pinnedIndex] = item;
    else pinned.items.push(item);
    await Promise.all([writeFile(pinnedPath(), pinned), writeFile(triedPath(), tried)]);
    return { pinned: pinned.items, tried: tried.items };
  });
}

export async function removeItem(id: string, from: "pinned" | "tried"): Promise<PinsState> {
  validateItemId(id);
  const targetPath = from === "pinned" ? pinnedPath() : triedPath();
  return withFileLock([targetPath], async () => {
    const file = await readFile(targetPath);
    file.items = file.items.filter((item) => item.id !== id);
    await writeFile(targetPath, file);
    const other = await readFile(from === "pinned" ? triedPath() : pinnedPath());
    return from === "pinned" ? { pinned: file.items, tried: other.items } : { pinned: other.items, tried: file.items };
  });
}

export async function exportToMarkdown(
  filter: { status?: "to-try" | "tried"; query?: string; tags?: string[] },
): Promise<string> {
  const lockPaths = filter.status === "to-try" ? [pinnedPath()] : filter.status === "tried" ? [triedPath()] : [pinnedPath(), triedPath()];
  return withFileLock(lockPaths, async () => {
    const state = await readAll();
    const pinned = filter.status === "tried" ? [] : state.pinned.filter((item) => matchItem(item, filter));
    const tried = filter.status === "to-try" ? [] : state.tried.filter((item) => matchItem(item, filter));
    const count = pinned.length + tried.length;
    const date = new Date().toISOString().slice(0, 10);
    const finalPath = await resolveFinalPath(config.favoritesDir, `${date}-pinned-export`);
    const frontmatter = [
      "---",
      "type: pin-export",
      `exported_at: ${new Date().toISOString()}`,
      `filter_status: ${filter.status ?? "all"}`,
      `filter_query: ${filter.query?.trim() || ""}`,
      `filter_tags: [${(filter.tags ?? []).join(", ")}]`,
      `count: ${count}`,
      "---",
      "",
      `# Pin 清单导出 · ${date}`,
      "",
    ];
    const sections = [
      pinned.length > 0 ? renderSection("📌 待试", pinned) : "",
      tried.length > 0 ? renderSection("🏆 已试", tried) : "",
    ].filter(Boolean);
    const markdown = [...frontmatter, ...(sections.length > 0 ? sections : ["> 无匹配 Pin"])].join("\n");
    await fs.mkdir(config.favoritesDir, { recursive: true });
    const tmpPath = `${finalPath}.${randomUUID()}.tmp`;
    await fs.writeFile(tmpPath, markdown, "utf8");
    await fs.rename(tmpPath, finalPath);
    return finalPath;
  });
}
