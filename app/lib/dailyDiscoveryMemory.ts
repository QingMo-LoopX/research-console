import "server-only";

import { promises as fs } from "node:fs";
import path from "node:path";

import { config } from "@/lib/config";
import { log } from "@/lib/log";
import type { Platform, Result } from "@/lib/shared/types";

type StoredDiscoveryItem = {
  firstSeenAt: string;
  lastSeenAt: string;
  result: Result;
};

type DiscoveryMemoryFile = {
  schema_version: 1;
  updated_at: string;
  items: StoredDiscoveryItem[];
};

const RECENT_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_ARCHIVE_FILES = 80;
const MAX_HISTORY_PER_PLATFORM = 100;
const HISTORY_TAG = "近24h曾上榜";

function memoryPath(): string {
  return path.resolve(config.archiveDir, "../daily-discovery-seen.json");
}

function cloneResult(result: Result): Result {
  return {
    ...result,
    tags: [...result.tags],
    insight: result.insight ? { ...result.insight } : undefined,
    metrics: result.metrics.map((metric) => ({ ...metric })),
  };
}

function isRecent(iso: string, now: number): boolean {
  const ts = new Date(iso).getTime();
  return Number.isFinite(ts) && now - ts <= RECENT_WINDOW_MS;
}

function normalizeHistoricalResult(result: Result): Result {
  const next = cloneResult(result);
  const summary = next.summary.trim();
  const reason = summary && summary !== "历史上榜项目"
    ? summary
    : "历史上榜项目";
  if (!next.tags.includes(HISTORY_TAG)) {
    next.tags = [HISTORY_TAG, ...next.tags];
  }

  next.insight = next.insight
    ? {
      ...next.insight,
      signal: next.insight.signal.includes(HISTORY_TAG)
        ? next.insight.signal
        : `${next.insight.signal} · ${HISTORY_TAG}`,
    }
    : {
      signal: `${HISTORY_TAG} · 当前未在瞬时榜`,
      reason,
      verdict: "回看",
    };

  return next;
}

async function readMemory(now: number): Promise<Map<string, StoredDiscoveryItem>> {
  try {
    const raw = await fs.readFile(memoryPath(), "utf8");
    const parsed = JSON.parse(raw) as Partial<DiscoveryMemoryFile>;
    const items = Array.isArray(parsed.items) ? parsed.items : [];
    return new Map(
      items
        .filter((item): item is StoredDiscoveryItem => (
          Boolean(item?.result?.id)
          && Boolean(item.firstSeenAt)
          && Boolean(item.lastSeenAt)
          && isRecent(item.lastSeenAt, now)
        ))
        .map((item) => [item.result.id, item]),
    );
  } catch {
    return new Map();
  }
}

function parsePlatformHeading(line: string): Platform | null {
  if (line === "## GitHub") return "github";
  return null;
}

function parseMetric(text: string, label: string, icon: string): { label: string; value: number; icon: string } | null {
  const match = text.match(new RegExp(`${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:([\\d,]+)`));
  if (!match) return null;
  const value = Number.parseInt(match[1]?.replace(/,/g, "") ?? "", 10);
  return Number.isFinite(value) ? { label, value, icon } : null;
}

function parseGitHubArchiveLine(line: string, timestamp: string): Result | null {
  const match = line.match(/^- \[([^\]]+)\]\((https:\/\/github\.com\/[^)]+)\)(.*?) · (.*)$/);
  if (!match) return null;

  const [, title, url, metricText, summary] = match;
  if (!title || !url) return null;

  const starsToday = parseMetric(metricText ?? "", "stars today", "star");
  const starsMatch = metricText?.match(/⭐([\d,]+)/);
  const forksMatch = metricText?.match(/🍴([\d,]+)/);
  const metrics = [
    starsToday,
    starsMatch ? { label: "stars", value: Number.parseInt(starsMatch[1].replace(/,/g, ""), 10), icon: "star" } : null,
    forksMatch ? { label: "forks", value: Number.parseInt(forksMatch[1].replace(/,/g, ""), 10), icon: "git-fork" } : null,
  ].filter((metric): metric is { label: string; value: number; icon: string } => {
    return metric !== null && Number.isFinite(metric.value);
  });

  return {
    id: `github:${title}`,
    platform: "github",
    title,
    subtitle: title.split("/")[0],
    url,
    summary: summary?.trim() || "历史上榜项目",
    tags: [HISTORY_TAG],
    timestamp,
    metrics: metrics.length > 0 ? metrics : [{ label: "stars", value: 0, icon: "star" }],
    raw: { source: "daily-discovery-archive" },
  };
}

function parseArchiveMarkdown(content: string, timestamp: string): Result[] {
  const results: Result[] = [];
  let platform: Platform | null = null;

  for (const line of content.split("\n")) {
    if (line.startsWith("## ")) {
      platform = parsePlatformHeading(line.trim());
      continue;
    }

    if (platform === "github" && line.startsWith("- [")) {
      const result = parseGitHubArchiveLine(line, timestamp);
      if (result) results.push(result);
    }
  }

  return results;
}

async function readArchiveBackfill(now: number): Promise<Map<string, StoredDiscoveryItem>> {
  const output = new Map<string, StoredDiscoveryItem>();
  let entries: Array<{ name: string; mtimeMs: number }> = [];

  try {
    const names = await fs.readdir(config.archiveDir);
    entries = (await Promise.all(
      names
        .filter((name) => name.includes("今日星标异动榜") && name.endsWith(".md"))
        .map(async (name) => {
          const stat = await fs.stat(path.join(config.archiveDir, name));
          return { name, mtimeMs: stat.mtimeMs };
        }),
    ))
      .filter((entry) => now - entry.mtimeMs <= RECENT_WINDOW_MS)
      .sort((left, right) => right.mtimeMs - left.mtimeMs)
      .slice(0, MAX_ARCHIVE_FILES);
  } catch {
    return output;
  }

  for (const entry of entries) {
    const filePath = path.join(config.archiveDir, entry.name);
    const timestamp = new Date(entry.mtimeMs).toISOString();
    try {
      const content = await fs.readFile(filePath, "utf8");
      for (const result of parseArchiveMarkdown(content, timestamp)) {
        const existing = output.get(result.id);
        if (existing && new Date(existing.lastSeenAt).getTime() >= entry.mtimeMs) continue;
        output.set(result.id, {
          firstSeenAt: existing?.firstSeenAt ?? timestamp,
          lastSeenAt: timestamp,
          result,
        });
      }
    } catch {
      // Backfill is best-effort; a corrupt archive should not block discovery.
    }
  }

  return output;
}

function trimHistory(items: StoredDiscoveryItem[]): StoredDiscoveryItem[] {
  const counts = new Map<Platform, number>();
  return items
    .sort((left, right) => new Date(right.lastSeenAt).getTime() - new Date(left.lastSeenAt).getTime())
    .filter((item) => {
      const count = counts.get(item.result.platform) ?? 0;
      if (count >= MAX_HISTORY_PER_PLATFORM) return false;
      counts.set(item.result.platform, count + 1);
      return true;
    });
}

async function writeMemory(items: StoredDiscoveryItem[], nowIso: string): Promise<void> {
  const filePath = memoryPath();
  const tmpPath = `${filePath}.tmp`;
  const payload: DiscoveryMemoryFile = {
    schema_version: 1,
    updated_at: nowIso,
    items,
  };

  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(tmpPath, JSON.stringify(payload, null, 2), "utf8");
  await fs.rename(tmpPath, filePath);
}

export async function mergeRecentDiscoveryResults(results: Result[], now: number = Date.now()): Promise<Result[]> {
  const nowIso = new Date(now).toISOString();
  const memory = await readMemory(now);
  const archiveBackfill = await readArchiveBackfill(now);

  for (const [id, item] of archiveBackfill) {
    if (!memory.has(id)) memory.set(id, item);
  }

  for (const result of results) {
    const existing = memory.get(result.id);
    memory.set(result.id, {
      firstSeenAt: existing?.firstSeenAt ?? nowIso,
      lastSeenAt: nowIso,
      result: cloneResult(result),
    });
  }

  const currentIds = new Set(results.map((result) => result.id));
  const recentItems = trimHistory([...memory.values()].filter((item) => isRecent(item.lastSeenAt, now)));

  try {
    await writeMemory(recentItems, nowIso);
  } catch (error) {
    log.warn("[dailyDiscoveryMemory] 写入失败", error);
  }

  return [
    ...results.map(cloneResult),
    ...recentItems
      .filter((item) => !currentIds.has(item.result.id))
      .map((item) => normalizeHistoricalResult(item.result)),
  ];
}
