import "server-only";

import { isAbortError, SourceError } from "@/lib/sources/base";
import type { Result, SearchOptions, Source } from "@/lib/shared/types";

type HuggingFaceTrendingItem = {
  repoData?: {
    id?: string;
    repoType?: string;
    downloads?: number;
    likes?: number;
    lastModified?: string;
    pipeline_tag?: string;
    tags?: string[];
  };
};

type HuggingFaceTrendingResponse = {
  recentlyTrending?: HuggingFaceTrendingItem[];
};

const TRENDING_URL = "https://huggingface.co/api/trending";

function withTimeout(signal?: AbortSignal): AbortSignal {
  return signal
    ? AbortSignal.any([signal, AbortSignal.timeout(30_000)])
    : AbortSignal.timeout(30_000);
}

function normalizeNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function repoUrl(repoId: string): string {
  return `https://huggingface.co/${repoId}`;
}

function buildSummary(repoType: string, pipelineTag: string): string {
  if (repoType && pipelineTag) {
    return `Hugging Face ${repoType} · ${pipelineTag}`;
  }
  if (repoType) {
    return `Hugging Face ${repoType}`;
  }
  return "Hugging Face trending item";
}

function buildInsight(input: {
  repoType: string;
  pipelineTag: string;
  downloads: number;
  likes: number;
}): Result["insight"] {
  const signalParts = [
    input.downloads > 0 ? `downloads ${input.downloads.toLocaleString("en-US")}` : "",
    input.likes > 0 ? `likes ${input.likes.toLocaleString("en-US")}` : "",
  ].filter(Boolean);
  const typeLabel = [input.repoType || "项目", input.pipelineTag].filter(Boolean).join(" · ");

  return {
    signal: signalParts.join(" · ") || "进入 Hugging Face Trending",
    reason: `${typeLabel || "模型 / Space"} 今日在 Hugging Face 上获得集中关注，适合判断模型、数据集或 Space 的新热度。`,
    verdict: input.downloads >= 10_000 || input.likes >= 1_000
      ? "优先点开"
      : input.downloads >= 1_000 || input.likes >= 100
        ? "值得扫一眼"
        : "可快速判断",
  };
}

function toResult(item: HuggingFaceTrendingItem): Result | null {
  const repo = item.repoData;
  const repoId = repo?.id?.trim();
  if (!repoId) {
    return null;
  }

  const repoType = repo?.repoType?.trim() ?? "";
  const pipelineTag = repo?.pipeline_tag?.trim() ?? "";
  const downloads = normalizeNumber(repo?.downloads);
  const likes = normalizeNumber(repo?.likes);
  const tags = [...new Set([repoType, pipelineTag, ...(repo?.tags ?? [])].filter(Boolean))].slice(0, 5);

  return {
    id: `huggingface:${repoId}`,
    platform: "huggingface",
    title: repoId,
    subtitle: repoType || "Hugging Face",
    url: repoUrl(repoId),
    summary: buildSummary(repoType, pipelineTag),
    insight: buildInsight({ repoType, pipelineTag, downloads, likes }),
    tags,
    timestamp: repo?.lastModified,
    metrics: [
      { label: "downloads", value: downloads, icon: "eye" },
      { label: "likes", value: likes, icon: "heart" },
    ],
    raw: item,
  };
}

export class HuggingFaceSource implements Source {
  name = "huggingface" as const;
  displayName = "Hugging Face";
  isDisabled = false;

  async search(_keywords: string[], opts: SearchOptions = {}): Promise<Result[]> {
    if (opts.mode !== "daily-discovery") {
      return [];
    }

    let response: Response;
    try {
      response = await fetch(TRENDING_URL, {
        headers: {
          Accept: "application/json",
          "User-Agent": "research-console/1.0",
        },
        signal: withTimeout(opts.signal),
      });
    } catch (error) {
      if (isAbortError(error)) {
        throw error;
      }
      const message = error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200);
      throw new SourceError("huggingface", `Hugging Face Trending 请求失败: ${message}`);
    }

    if (!response.ok) {
      throw new SourceError("huggingface", `Hugging Face Trending 请求失败: HTTP ${response.status}`);
    }

    let payload: HuggingFaceTrendingResponse;
    try {
      payload = (await response.json()) as HuggingFaceTrendingResponse;
    } catch {
      throw new SourceError("huggingface", "Hugging Face Trending 返回格式异常");
    }

    const items = Array.isArray(payload.recentlyTrending) ? payload.recentlyTrending : [];
    const limit = typeof opts.limit === "number" ? opts.limit : 25;
    const results = items
      .map(toResult)
      .filter((result): result is Result => Boolean(result))
      .sort((left, right) => (right.metrics[0]?.value ?? 0) - (left.metrics[0]?.value ?? 0))
      .slice(0, limit);

    if (results.length === 0) {
      throw new SourceError("huggingface", "Hugging Face Trending 暂无可解析结果");
    }

    return results;
  }
}
