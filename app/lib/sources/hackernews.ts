import "server-only";

import { isAbortError, SourceError } from "@/lib/sources/base";
import type { Result, SearchOptions, Source } from "@/lib/shared/types";

type HackerNewsItem = {
  id?: number;
  type?: string;
  by?: string;
  time?: number;
  title?: string;
  url?: string;
  score?: number;
  kids?: number[];
  descendants?: number;
};

const BASE_URL = "https://hacker-news.firebaseio.com/v0";
const SHOW_STORIES_URL = `${BASE_URL}/showstories.json`;

function withTimeout(signal?: AbortSignal): AbortSignal {
  return signal
    ? AbortSignal.any([signal, AbortSignal.timeout(30_000)])
    : AbortSignal.timeout(30_000);
}

function normalizeNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function hostFromUrl(url: string | undefined): string {
  if (!url) {
    return "news.ycombinator.com";
  }
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "external link";
  }
}

function commentsUrl(id: number): string {
  return `https://news.ycombinator.com/item?id=${id}`;
}

function cleanShowHnTitle(title: string): string {
  return title.replace(/^Show HN:\s*/i, "").replace(/\s+/g, " ").trim();
}

function parseTitle(title: string): { name: string; pitch: string } {
  const cleaned = cleanShowHnTitle(title);
  const pitchMatch = cleaned.match(/^(.+?)\s+[—–-]\s+(.+)$/);
  if (!pitchMatch) {
    return { name: "", pitch: cleaned };
  }

  return {
    name: pitchMatch[1]?.trim() ?? "",
    pitch: pitchMatch[2]?.trim() ?? cleaned,
  };
}

function withName(name: string, fallback: string): string {
  return name ? `${name} 是${fallback}` : fallback;
}

function inferProjectBrief(title: string): { what: string; angle: string } {
  const { name, pitch } = parseTitle(title);
  const text = `${name} ${pitch}`.toLowerCase();

  if (text.includes("meeting") || text.includes("transcript") || text.includes("mid-call")) {
    return {
      what: withName(name, "本地优先的会议转录与重点标记工具"),
      angle: "看隐私、本地 AI、会议中标记和会后整理工作流是否有刚需",
    };
  }

  if (text.includes("jira") || text.includes("collaboration") || text.includes("project management")) {
    return {
      what: withName(name, "面向人-AI协作的轻量项目管理工具"),
      angle: "看团队协作、任务流和 AI 参与项目管理是否能替代重型工具",
    };
  }

  if (text.includes("map") || text.includes("roman empire") || text.includes("lived in")) {
    return {
      what: withName(name, "围绕人物、地点和历史数据的互动地图 / 数据浏览器"),
      angle: "看垂直数据集、地图可视化和教育/研究场景能否形成小众产品机会",
    };
  }

  if (text.includes("website") && (text.includes("offline") || text.includes("binary"))) {
    return {
      what: withName(name, "把网站封装成离线单文件的归档 / 阅读工具"),
      angle: "看离线访问、知识保存、文档分发和本地优先工具链需求",
    };
  }

  if (text.includes("ray tracer") || text.includes("from scratch")) {
    return {
      what: withName(name, "开发者学习/展示型技术项目"),
      angle: "看技术内容、教程化产品和可视化实现过程的传播潜力",
    };
  }

  if (text.includes("agent") || text.includes("console")) {
    return {
      what: withName(name, "面向 AI agent 或开发者工作流的工具"),
      angle: "看 agent 调试、运行监控、工具调用和开发者控制台需求",
    };
  }

  if (text.includes("alternative")) {
    return {
      what: withName(name, `一个替代型工具：${pitch}`),
      angle: "看它替代了什么旧流程，以及 HN 评论里最在意的迁移成本",
    };
  }

  return {
    what: withName(name, pitch),
    angle: "看 HN 评论里的具体使用场景、质疑点、替代方案和愿付费信号",
  };
}

function buildReason(title: string): string {
  const brief = inferProjectBrief(title);
  return `它是什么：${brief.what}。可挖掘点：${brief.angle}。`;
}

function buildInsight(input: { score: number; comments: number; title: string }): Result["insight"] {
  return {
    signal: `${input.score.toLocaleString("en-US")} points · ${input.comments.toLocaleString("en-US")} comments`,
    reason: buildReason(input.title),
    verdict: input.score >= 500 || input.comments >= 150
      ? "优先点开"
      : input.score >= 100 || input.comments >= 30
        ? "值得扫一眼"
        : "可快速判断",
  };
}

function toResult(item: HackerNewsItem): Result | null {
  if (!item.id || !item.title) {
    return null;
  }

  const score = normalizeNumber(item.score);
  const comments = normalizeNumber(item.descendants ?? item.kids?.length);
  const host = hostFromUrl(item.url);
  const timestamp = item.time ? new Date(item.time * 1000).toISOString() : undefined;

  return {
    id: `hackernews:${item.id}`,
    platform: "hackernews",
    title: item.title,
    subtitle: item.by,
    url: item.url || commentsUrl(item.id),
    discussionUrl: commentsUrl(item.id),
    summary: host,
    insight: buildInsight({ score, comments, title: item.title }),
    tags: ["Show HN", host].filter(Boolean),
    timestamp,
    metrics: [
      { label: "points", value: score, icon: "star" },
      { label: "comments", value: comments, icon: "message" },
    ],
    raw: item,
  };
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "research-console/1.0",
      },
      signal: withTimeout(signal),
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    const message = error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200);
    throw new SourceError("hackernews", `Hacker News 请求失败: ${message}`);
  }

  if (!response.ok) {
    throw new SourceError("hackernews", `Hacker News 请求失败: HTTP ${response.status}`);
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new SourceError("hackernews", "Hacker News 返回格式异常");
  }
}

async function fetchItems(ids: number[], limit: number, signal?: AbortSignal): Promise<Result[]> {
  const results: Result[] = [];

  for (let index = 0; index < ids.length && results.length < limit; index += 5) {
    const batch = ids.slice(index, index + 5);
    const settled = await Promise.allSettled(
      batch.map((id) => fetchJson<HackerNewsItem>(`${BASE_URL}/item/${id}.json`, signal)),
    );

    for (const outcome of settled) {
      if (outcome.status === "rejected" && isAbortError(outcome.reason)) {
        throw outcome.reason;
      }
      if (outcome.status !== "fulfilled") {
        continue;
      }

      const result = toResult(outcome.value);
      if (result) {
        results.push(result);
      }
    }
  }

  return results;
}

export class HackerNewsSource implements Source {
  name = "hackernews" as const;
  displayName = "Hacker News";
  isDisabled = false;

  async search(_keywords: string[], opts: SearchOptions = {}): Promise<Result[]> {
    if (opts.mode !== "daily-discovery") {
      return [];
    }

    const ids = await fetchJson<unknown>(SHOW_STORIES_URL, opts.signal);
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === "number")) {
      throw new SourceError("hackernews", "Hacker News showstories 返回格式异常");
    }

    const limit = typeof opts.limit === "number" ? opts.limit : 25;
    const results = await fetchItems(ids.slice(0, Math.max(limit * 3, 30)), limit, opts.signal);
    if (results.length === 0) {
      throw new SourceError("hackernews", "Hacker News 暂无可解析结果");
    }

    return results.sort((left, right) => (right.metrics[0]?.value ?? 0) - (left.metrics[0]?.value ?? 0));
  }
}
