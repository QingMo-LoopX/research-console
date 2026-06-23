import "server-only";

import { config } from "@/lib/config";
import { isAbortError, SourceError } from "@/lib/sources/base";
import type { Result, ResultLayer, SearchOptions, Source } from "@/lib/shared/types";

type GitHubRepository = {
  full_name: string;
  html_url: string;
  description: string | null;
  language: string | null;
  topics?: string[];
  stargazers_count: number;
  forks_count: number;
  created_at?: string;
  pushed_at: string;
  owner: { login: string };
  name: string;
};

type GitHubSearchResponse = {
  items?: GitHubRepository[];
};

const DEFAULT_GITHUB_FETCH_LIMIT = 20;
const MAX_GITHUB_FETCH_LIMIT = 100;
const AI_GROWTH_LOOKBACK_DAYS = 90;
const GITHUB_TRENDING_URL = "https://github.com/trending?since=daily";

function withTimeout(signal?: AbortSignal): AbortSignal {
  return signal
    ? AbortSignal.any([signal, AbortSignal.timeout(30_000)])
    : AbortSignal.timeout(30_000);
}

function normalizeKeywords(keywords: string[]): string[] {
  return [...new Set(keywords.map((keyword) => keyword.trim()).filter(Boolean))];
}

function summarize(description: string | null): string {
  const text = (description ?? "暂无仓库描述").trim();
  return text.length <= 280 ? text : `${text.slice(0, 277)}...`;
}

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&#x2F;/g, "/");
}

function stripHtml(value: string): string {
  return decodeHtml(value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim());
}

function parseNumber(value: string | undefined): number {
  if (!value) {
    return 0;
  }
  const normalized = value.replace(/,/g, "").trim();
  const parsed = Number.parseInt(normalized, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function buildTrendingInsight(input: {
  fullName: string;
  language: string;
  summary: string;
  starsToday: number;
  stars: number;
  forks: number;
}): Result["insight"] {
  const normalizedSummary = input.summary === "暂无仓库描述" ? "" : input.summary;
  const reason = normalizedSummary
    ? normalizedSummary
    : "今天获得明显关注，建议打开确认项目定位";
  const verdict = input.starsToday >= 1_000
    ? "优先点开"
    : input.starsToday >= 300
      ? "值得扫一眼"
      : "可快速判断";

  return {
    signal: `今日新增 ${input.starsToday.toLocaleString("en-US")} stars · 总星标 ${input.stars.toLocaleString("en-US")} · forks ${input.forks.toLocaleString("en-US")}`,
    reason,
    verdict,
  };
}

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[_/\\-]+/g, " ")
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripWrappingQuotes(value: string): string {
  return value.replace(/^"+|"+$/g, "").trim();
}

function splitKeywordTokens(keyword: string): string[] {
  return normalizeSearchText(stripWrappingQuotes(keyword))
    .split(" ")
    .filter(Boolean)
    .filter((token) => /[\u4e00-\u9fa5]/.test(token) || token.length >= 2);
}

function buildSearchableText(result: Result): string {
  return normalizeSearchText(
    [result.title, result.subtitle, result.summary, result.tags.join(" ")]
      .filter(Boolean)
      .join(" "),
  );
}

function includesAny(text: string, needles: string[]): boolean {
  return needles.some((needle) => text.includes(needle));
}

function classifyGitHubResult(result: Result): ResultLayer {
  const text = buildSearchableText(result);
  const tokens = text.split(" ").filter(Boolean);
  const hasPrd =
    tokens.includes("prd")
    || tokens.includes("prds")
    || text.includes("product requirement document")
    || text.includes("product requirements document");
  const directMarkers = [
    "prd generator",
    "prd writer",
    "prd creator",
    "prd template",
    "product requirement document",
    "product requirements document",
  ];
  const workflowMarkers = [
    "workflow",
    "prompt",
    "agent",
    "agents",
    "claude code",
    "mcp",
    "framework",
    "specification driven",
    "spec driven",
    "tech design",
    "mvp",
    "skill",
    "skills",
  ];
  const adjacentMarkers = [
    "requirements management",
    "requirements",
    "documentation",
    "specification",
    "specifications",
    "gherkin",
    "traceability",
    "product management",
  ];

  if (hasPrd && includesAny(text, workflowMarkers)) {
    return "workflow";
  }

  if (includesAny(text, directMarkers)) {
    return "direct";
  }

  if (hasPrd || includesAny(text, adjacentMarkers)) {
    return "adjacent";
  }

  return "other";
}

function keywordMatchesResult(keyword: string, result: Result): boolean {
  const phrase = normalizeSearchText(stripWrappingQuotes(keyword));
  if (!phrase) {
    return false;
  }

  const searchableText = buildSearchableText(result);
  if (!searchableText) {
    return false;
  }

  if (/[\u4e00-\u9fa5]/.test(phrase)) {
    return searchableText.includes(phrase);
  }

  if (phrase.includes(" ") && searchableText.includes(phrase)) {
    return true;
  }

  const tokens = splitKeywordTokens(keyword);
  if (tokens.length === 0) {
    return false;
  }

  const matchedTokenCount = tokens.filter((token) => searchableText.includes(token)).length;
  if (tokens.length === 1) {
    return matchedTokenCount === 1;
  }

  return matchedTokenCount >= Math.min(2, tokens.length);
}

function filterResultsByKeywords(results: Result[], keywords: string[]): Result[] {
  if (results.length === 0 || keywords.length === 0) {
    return results;
  }

  return results.filter((result) => keywords.some((keyword) => keywordMatchesResult(keyword, result)));
}

// 3 * 365 = 1095 天；不处理闰年，阈值差 0-1 天可接受
const FRESHNESS_CUTOFF_MS = 3 * 365 * 24 * 60 * 60 * 1000;

// 过滤超过 3 年未推送的仓库。
// 无 pushed_at 或格式异常的保守保留——镜像/cache 仓库也接受入池，不为 5% 误伤做 95% 误删。
function filterByFreshness(results: Result[], now: number = Date.now()): Result[] {
  const cutoff = now - FRESHNESS_CUTOFF_MS;
  return results.filter((result) => {
    if (!result.timestamp) return true;
    const ts = new Date(result.timestamp).getTime();
    if (Number.isNaN(ts)) return true;
    return ts >= cutoff;
  });
}

function toHttpMessage(status: number): string {
  if (status === 401) {
    return "GitHub 鉴权失败";
  }
  if (status === 403 || status === 429) {
    return "GitHub 限流或权限不足";
  }
  if (status >= 500) {
    return "GitHub 服务暂不可用";
  }
  return `GitHub 请求失败: HTTP ${status}`;
}

function parseTrendingResults(html: string, limit: number): Result[] {
  const today = new Date().toISOString();
  const blocks = html.split(/<article\b[^>]*class="[^"]*\bBox-row\b[^"]*"[^>]*>/).slice(1);
  const results: Result[] = [];
  const seen = new Set<string>();

  for (const block of blocks) {
    const repoMatch = block.match(/<h2[\s\S]*?<a[^>]+href="\/([^"?#]+\/[^"?#]+)"[\s\S]*?<\/a>/);
    if (!repoMatch) {
      continue;
    }

    const fullName = stripHtml(repoMatch[1]).replace(/\s+/g, "");
    if (!/^[^/]+\/[^/]+$/.test(fullName) || seen.has(fullName)) {
      continue;
    }

    const descriptionMatch = block.match(/<p[^>]*class="[^"]*\bcol-9\b[^"]*"[^>]*>([\s\S]*?)<\/p>/);
    const languageMatch = block.match(/<span[^>]*itemprop="programmingLanguage"[^>]*>([\s\S]*?)<\/span>/);
    const starsMatch = block.match(new RegExp(`href="/${fullName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/stargazers"[\\s\\S]*?<\\/svg>\\s*([\\d,]+)`));
    const forksMatch = block.match(new RegExp(`href="/${fullName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/forks"[\\s\\S]*?<\\/svg>\\s*([\\d,]+)`));
    const todayStarsMatch = block.match(/([\d,]+)\s+stars?\s+today/i);
    const language = languageMatch ? stripHtml(languageMatch[1]) : "";
    const summary = descriptionMatch ? stripHtml(descriptionMatch[1]) : "暂无仓库描述";
    const starsToday = parseNumber(todayStarsMatch?.[1]);
    const stars = parseNumber(starsMatch?.[1]);
    const forks = parseNumber(forksMatch?.[1]);
    const owner = fullName.split("/")[0] ?? "";

    seen.add(fullName);
    results.push({
      id: `github:${fullName}`,
      platform: "github",
      title: fullName,
      subtitle: owner,
      url: `https://github.com/${fullName}`,
      summary,
      insight: buildTrendingInsight({ fullName, language, summary, starsToday, stars, forks }),
      tags: [language].filter(Boolean),
      timestamp: today,
      metrics: [
        { label: "stars today", value: starsToday, icon: "star" },
        { label: "stars", value: stars, icon: "star" },
        { label: "forks", value: forks, icon: "git-fork" },
      ],
      raw: { source: "github-trending", fullName, starsToday, stars, forks },
    });

    if (results.length >= limit) {
      break;
    }
  }

  return results.sort((left, right) => (right.metrics[0]?.value ?? 0) - (left.metrics[0]?.value ?? 0));
}

async function fetchTrendingResults(limit: number, signal?: AbortSignal): Promise<Result[]> {
  let response: Response;
  try {
    response = await fetch(GITHUB_TRENDING_URL, {
      headers: {
        Accept: "text/html",
        "User-Agent": "research-console/1.0",
      },
      signal: withTimeout(signal),
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }

    const message = error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200);
    throw new SourceError("github", `GitHub Trending 请求失败: ${message}`);
  }

  if (!response.ok) {
    throw new SourceError("github", toHttpMessage(response.status));
  }

  const html = await response.text();
  const results = parseTrendingResults(html, limit);
  if (results.length === 0) {
    throw new SourceError("github", "GitHub Trending 页面解析失败");
  }
  return results;
}

function formatDateDaysAgo(days: number, now: number = Date.now()): string {
  return new Date(now - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function buildQualifier(opts: SearchOptions): string {
  if (opts.mode === "ai-growth") {
    return `in:name,description+stars:>10+created:>=${formatDateDaysAgo(AI_GROWTH_LOOKBACK_DAYS)}`;
  }

  return "in:name,description+stars:>10";
}

function toResult(repo: GitHubRepository, opts: SearchOptions = {}): Result {
  const tags = [
    ...new Set(
      [repo.language, ...(repo.topics ?? [])].filter(
        (value): value is string => Boolean(value),
      ),
    ),
  ];

  return {
    id: `github:${repo.full_name}`,
    platform: "github",
    layer: undefined,
    title: repo.full_name,
    subtitle: repo.owner.login,
    url: repo.html_url,
    summary: summarize(repo.description),
    tags,
    timestamp: opts.mode === "ai-growth" ? repo.created_at ?? repo.pushed_at : repo.pushed_at,
    metrics: [
      { label: "stars", value: repo.stargazers_count, icon: "star" },
      { label: "forks", value: repo.forks_count, icon: "git-fork" },
    ],
    raw: repo,
  };
}

async function fetchKeywordResults(
  keyword: string,
  limit: number,
  opts: SearchOptions,
  signal?: AbortSignal,
): Promise<Result[]> {
  const qualifier = buildQualifier(opts);
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(keyword)}+${qualifier}&sort=stars&order=desc&per_page=${limit}`;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };

  if (config.githubToken) {
    headers.Authorization = `Bearer ${config.githubToken}`;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      headers,
      signal: withTimeout(signal),
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }

    const message =
      error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200);
    throw new SourceError("github", `GitHub 请求失败: ${message}`);
  }

  if (!response.ok) {
    throw new SourceError("github", toHttpMessage(response.status));
  }

  let payload: GitHubSearchResponse;
  try {
    payload = (await response.json()) as GitHubSearchResponse;
  } catch {
    throw new SourceError("github", "GitHub 返回格式异常");
  }

  if (!Array.isArray(payload.items)) {
    throw new SourceError("github", "GitHub 返回格式异常");
  }

  return payload.items.map((repo) => toResult(repo, opts));
}

async function chunkedConcurrent<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R[]>,
): Promise<R[]> {
  const output: R[] = [];
  let allRejected = true;

  for (let index = 0; index < items.length; index += limit) {
    const batch = items.slice(index, index + limit);
    const settled = await Promise.allSettled(batch.map(fn));

    for (const result of settled) {
      if (result.status === "rejected" && isAbortError(result.reason)) {
        throw result.reason;
      }

      if (result.status === "fulfilled") {
        output.push(...result.value);
        allRejected = false;
      }
    }
  }

  if (allRejected && items.length > 0) {
    throw new SourceError("github", "全部关键词查询均失败");
  }

  return output;
}

export class GitHubSource implements Source {
  name = "github" as const;
  displayName = "GitHub";
  isDisabled = false;

  async search(keywords: string[], opts: SearchOptions = {}): Promise<Result[]> {
    const normalizedKeywords = normalizeKeywords(keywords);
    const resultLimit = opts.limit;
    const fetchLimit = Math.min(
      MAX_GITHUB_FETCH_LIMIT,
      Math.max(resultLimit ?? 0, DEFAULT_GITHUB_FETCH_LIMIT),
    );

    if (opts.mode === "daily-discovery") {
      return await fetchTrendingResults(typeof resultLimit === "number" ? resultLimit : 25, opts.signal);
    }

    if (normalizedKeywords.length === 0) {
      return [];
    }

    try {
      const results = await chunkedConcurrent(normalizedKeywords, 2, (keyword) =>
        fetchKeywordResults(keyword, fetchLimit, opts, opts.signal),
      );
      const deduped = new Map<string, Result>();

      for (const result of results) {
        deduped.set(result.title, {
          ...result,
          layer: opts.mode === "ai-growth" ? undefined : classifyGitHubResult(result),
        });
      }

      const ranked = [...deduped.values()]
        .sort((left, right) => (right.metrics[0]?.value ?? 0) - (left.metrics[0]?.value ?? 0));
      const fresh = filterByFreshness(ranked);

      // 三层兜底（spec rev a）：fresh 全空 → 降级回 ranked，避免"全部 >3 年"时静默返回 0 条
      if (fresh.length === 0) {
        const filtered = filterResultsByKeywords(ranked, normalizedKeywords);
        const fallback = filtered.length > 0 ? filtered : ranked;
        return typeof resultLimit === "number" ? fallback.slice(0, resultLimit) : fallback;
      }

      const filtered = filterResultsByKeywords(fresh, normalizedKeywords);
      const finalResults = filtered.length > 0 ? filtered : fresh;

      return typeof resultLimit === "number"
        ? finalResults.slice(0, resultLimit)
        : finalResults;
    } catch (error) {
      if (isAbortError(error)) {
        throw error;
      }

      if (error instanceof SourceError) {
        throw error;
      }

      const message =
        error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200);
      throw new SourceError("github", `GitHub 未知错误: ${message}`);
    }
  }
}
