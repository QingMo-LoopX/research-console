import "server-only";
import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import * as archive from "@/lib/archive";
import { config } from "@/lib/config";
import { mergeRecentDiscoveryResults } from "@/lib/dailyDiscoveryMemory";
import { log } from "@/lib/log";
import { redact } from "@/lib/redact";
import { GitHubSource } from "@/lib/sources/github";
import { HackerNewsSource } from "@/lib/sources/hackernews";
import { HuggingFaceSource } from "@/lib/sources/huggingface";
import { isAbortError, SourceError } from "@/lib/sources/base";
import { ProductHuntSource } from "@/lib/sources/producthunt";
import { XSource } from "@/lib/sources/x";
import type { Platform, ResearchMode, ResearchResponse, Result, Source } from "@/lib/shared/types";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const ANTHROPIC_TIMEOUT_MS = 30_000;
const PLATFORM_KEYS: Platform[] = ["github", "huggingface", "producthunt", "hackernews", "x", "xiaohongshu"];
const TRANSLATION_SYSTEM_PROMPT = `你是 research-console 的关键词翻译器。
目标：把中文调研需求改写成 GitHub / X 的高精度搜索关键词。

## 输出格式
JSON 对象，固定结构：
{
  "github": [...],   // 8-12 个，含中英文 + 项目名
  "x": [...],        // 5-8 个英文为主
  "xiaohongshu": [], // pilot-01 留空
  "producthunt": []  // pilot-01 留空
}

## github 关键词构成（每条单独一行）
A. 英文精确词组（3-5 个）：必须 2-4 词，**不要 OR 拆开后仍是单宽词**的组合（如「requirements writing tool」NOT OK，因为拆开后 "writing" "tool" 单独命中噪音；「PRD generator」OK；「product spec doc」OK）
B. 中文精确词组（2-4 个）：直接用中文搜，覆盖中文开发者项目（典型如「PRD 工具」「需求文档生成」「产品文档」）
C. **已知具体项目名**（**0-3 个，仅当高度确信**）：基于你的训练知识，**只列你确实记得存在且与 query 直接相关**的开源项目仓库名（如 "GTPlanner"、"vibe-coding-prompt-template"、"prd-generator"、"BMAD-METHOD"）。**任何一丝不确定都宁可不列**；**禁止凭空造名字**（如「PRD-master」「Project-Requirements-Tool」这种听起来像但不一定存在的）；如完全没有把握的相关项目，C 类返回空数组

## phrase 化规则（重要）
所有**含 2 个及以上单词**的英文关键词，必须用**双引号包裹**（GitHub phrase search），强制连续匹配：
- ✓ \`"PRD generator"\`
- ✓ \`"product requirements document"\`
- ✗ \`PRD generator\`（不带引号会被 OR 拆开）
- 单词项目名（如 \`GTPlanner\`、\`ralph\`）和中文短词（如 \`PRD 工具\`）**不需要引号**

## 例外（单字 query）
仅当用户原 query 翻译成英文后只剩 1 个核心实体词（telegram、docker、kubernetes、tailwind 等），允许该词独立作为一个条目，其他条目仍按 A/B/C 规则。

## 硬规则
- 只输出 JSON，不要 markdown 包裹，不要解释
- 关键词去重，不要整句标点
- 中文不加引号，英文短语必须加引号
- 不知道某类（如某 query 没有"已知项目名"想得到的），可以少给，但 github 总数应有 8-12
`;
const SUMMARY_ZH_SYSTEM_PROMPT = `你是中文产品文案。下面是若干 GitHub 项目的英文 description。为每个生成 1 句中文（≤80 字符），讲清「这是什么 · 解决什么」，避免直译。只返回 JSON：{"summaries":["..."]}，summaries 长度等于输入数组长度。空 description 输出空字符串。`;
type TranslationCacheEntry = {
  ts: number;
  translations: Record<Platform, string[]>;
};
type TranslationCache = Map<string, TranslationCacheEntry>;
type DailyDiscoveryCacheEntry = {
  ts: number;
  response: ResearchResponse;
};
type ModelTextRequest = {
  system: string;
  user: string;
  maxTokens: number;
  signal?: AbortSignal;
};
type OpenRouterChatResponse = {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
    };
  }>;
};
const QUERY_FRAGMENT_SUFFIXES = [
  "生成器",
  "工作流",
  "需求文档",
  "产品文档",
  "产品需求",
  "写作",
  "工具",
  "模板",
  "文档",
  "框架",
  "助手",
];
const AI_GROWTH_KEYWORDS = [
  '"artificial intelligence"',
  '"generative AI"',
  '"AI agent"',
  '"large language model"',
  '"machine learning"',
  '"deep learning"',
  "LLM",
  "RAG",
  "AI",
];
const DAILY_DISCOVERY_LABELS: Record<Platform, string[]> = {
  github: ["GitHub Trending", "daily", "stars today"],
  huggingface: ["Hugging Face Trending", "models", "spaces"],
  producthunt: ["Product Hunt", "launches", "votes"],
  hackernews: ["Show HN", "developer discussion", "points"],
  x: [],
  xiaohongshu: [],
};
declare global {
  var __research_translation_cache: TranslationCache | undefined;
  var __research_daily_discovery_cache: DailyDiscoveryCacheEntry | undefined;
}
const translationCache = globalThis.__research_translation_cache ??= new Map<string, TranslationCacheEntry>();
let dailyDiscoveryCache = globalThis.__research_daily_discovery_cache;
let anthropicClient: Anthropic | null = null;
export const REGISTERED_SOURCES: Source[] = [
  new GitHubSource(),
  new HuggingFaceSource(),
  new ProductHuntSource(),
  new HackerNewsSource(),
  new XSource(),
];
function getAnthropicClient(): Anthropic {
  anthropicClient ??= new Anthropic({
    apiKey: config.anthropicApiKey,
    timeout: ANTHROPIC_TIMEOUT_MS,
    maxRetries: 0,
  });
  return anthropicClient;
}
function withModelTimeout(signal?: AbortSignal): AbortSignal {
  return signal
    ? AbortSignal.any([signal, AbortSignal.timeout(ANTHROPIC_TIMEOUT_MS)])
    : AbortSignal.timeout(ANTHROPIC_TIMEOUT_MS);
}
function extractOpenRouterText(payload: OpenRouterChatResponse): string {
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content.map((block) => block.text ?? "").join("");
  }
  throw new Error("OpenRouter 返回结构异常");
}
async function completeWithOpenRouter(input: ModelTextRequest): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${config.openRouterBaseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.openRouterApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: config.openRouterModel,
        max_tokens: input.maxTokens,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: input.system },
          { role: "user", content: input.user },
        ],
      }),
      signal: withModelTimeout(input.signal),
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    const message = error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200);
    throw new Error(`OpenRouter 请求失败: ${message}`);
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`OpenRouter 请求失败: HTTP ${response.status} ${body.slice(0, 200)}`.trim());
  }

  const payload = (await response.json()) as OpenRouterChatResponse;
  return extractOpenRouterText(payload);
}
async function completeText(input: ModelTextRequest): Promise<string> {
  if (config.modelProvider === "openrouter") {
    return await completeWithOpenRouter(input);
  }

  const response = await getAnthropicClient().messages.create(
    {
      model: config.anthropicModel,
      max_tokens: input.maxTokens,
      system: [
        {
          type: "text",
          text: input.system,
          cache_control: { type: "ephemeral" },
        },
      ],
      messages: [{ role: "user", content: input.user }],
    },
    { signal: input.signal },
  );
  return extractText(response.content as Array<{ type: string; text?: string }>);
}
function createPlatformRecord<T>(factory: (platform: Platform) => T): Record<Platform, T> {
  return {
    github: factory("github"),
    huggingface: factory("huggingface"),
    producthunt: factory("producthunt"),
    hackernews: factory("hackernews"),
    x: factory("x"),
    xiaohongshu: factory("xiaohongshu"),
  };
}
function cacheKey(query: string): string {
  return createHash("sha1").update(query).digest("hex");
}
function stripMarkdownFence(content: string): string {
  return content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
}
function extractText(content: Array<{ type: string; text?: string }>): string {
  return content.filter((block) => block.type === "text").map((block) => block.text ?? "").join("");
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
function deriveGitHubQueryFragments(query: string): string[] {
  const compact = query.trim().replace(/\s+/g, "");
  if (!compact) {
    return [];
  }

  const match = compact.match(/^([A-Za-z0-9][A-Za-z0-9+._-]{1,15})([\u4e00-\u9fa5]{2,12})$/u);
  if (!match) {
    return [];
  }

  const [, prefix, suffix] = match;
  const fragments = new Set<string>([prefix, compact]);

  for (const tail of QUERY_FRAGMENT_SUFFIXES) {
    if (!suffix.endsWith(tail)) {
      continue;
    }

    const head = suffix.slice(0, Math.max(0, suffix.length - tail.length));
    if (head.length >= 2) {
      fragments.add(`${prefix}${head}`);
    }
    fragments.add(`${prefix}${tail}`);
    break;
  }

  return [...fragments];
}
function mergeGitHubKeywords(query: string, keywords: string[]): string[] {
  const merged = new Set<string>(keywords);

  for (const fragment of deriveGitHubQueryFragments(query)) {
    merged.add(fragment);
  }

  return [...merged].slice(0, 18);
}
function isLikelyNamedEntityPhrase(query: string): boolean {
  const normalized = query.trim().replace(/\s+/g, " ");
  if (!/^[\x20-\x7E]+$/.test(normalized)) {
    return false;
  }

  const tokens = normalized.split(" ").filter(Boolean);
  if (tokens.length < 2 || tokens.length > 5) {
    return false;
  }

  return tokens.every((token) => /^[A-Z0-9][A-Za-z0-9+._-]*$/.test(token));
}
function compactNamedEntity(query: string): string {
  return query.replace(/[^A-Za-z0-9]/g, "");
}
function tightenGitHubKeywordsForNamedEntity(query: string, keywords: string[]): string[] {
  if (!isLikelyNamedEntityPhrase(query)) {
    return mergeGitHubKeywords(query, keywords);
  }

  const phrase = query.trim().replace(/\s+/g, " ").replace(/"/g, "");
  const phraseText = normalizeSearchText(phrase);
  const phraseTokens = new Set(phraseText.split(" ").filter(Boolean));
  const compact = compactNamedEntity(phrase);
  const kept = keywords.filter((keyword) => {
    const text = normalizeSearchText(keyword.replace(/^"+|"+$/g, ""));
    if (!text) return false;
    if (phraseTokens.has(text)) return false;
    return text.includes(phraseText) || phraseText.includes(text) || text === normalizeSearchText(compact);
  });

  return [
    `"${phrase}"`,
    phrase,
    compact,
    compact.toLowerCase(),
    ...kept,
  ].filter((item, index, items) => item && items.indexOf(item) === index).slice(0, 12);
}
function buildFallbackTranslations(query: string): Record<Platform, string[]> {
  const normalizedQuery = query.trim().replace(/\s+/g, " ");
  const translations = createPlatformRecord<string[]>(() => []);
  const githubKeywords = new Set<string>();

  if (normalizedQuery) {
    if (/^[\x20-\x7E]+$/.test(normalizedQuery) && normalizedQuery.includes(" ")) {
      githubKeywords.add(`"${normalizedQuery.replace(/"/g, "")}"`);
    }
    githubKeywords.add(normalizedQuery);
    if (isLikelyNamedEntityPhrase(normalizedQuery)) {
      const compact = compactNamedEntity(normalizedQuery);
      githubKeywords.add(compact);
      githubKeywords.add(compact.toLowerCase());
    }
  }

  for (const fragment of deriveGitHubQueryFragments(normalizedQuery)) {
    githubKeywords.add(fragment);
  }

  if (!isLikelyNamedEntityPhrase(normalizedQuery)) {
    for (const token of normalizedQuery.split(" ")) {
      const normalizedToken = token.trim().replace(/^"+|"+$/g, "");
      if (normalizedToken.length >= 2) {
        githubKeywords.add(normalizedToken);
      }
    }
  }

  translations.github = [...githubKeywords].filter(Boolean).slice(0, 12);
  return translations;
}
function buildAiGrowthTranslations(): Record<Platform, string[]> {
  const translations = createPlatformRecord<string[]>(() => []);
  translations.github = AI_GROWTH_KEYWORDS;
  return translations;
}
function buildDailyDiscoveryTranslations(): Record<Platform, string[]> {
  const translations = createPlatformRecord<string[]>(() => []);
  for (const platform of PLATFORM_KEYS) {
    translations[platform] = DAILY_DISCOVERY_LABELS[platform];
  }
  return translations;
}
function cloneResearchResponse(response: ResearchResponse): ResearchResponse {
  return {
    ...response,
    translations: createPlatformRecord((platform) => [...response.translations[platform]]),
    results: response.results.map((result) => ({
      ...result,
      tags: [...result.tags],
      insight: result.insight ? { ...result.insight } : undefined,
      metrics: result.metrics.map((metric) => ({ ...metric })),
    })),
    perSourceCount: { ...response.perSourceCount },
    sourceErrors: { ...response.sourceErrors },
    sourceDisabled: [...response.sourceDisabled],
  };
}
function readDailyDiscoveryCache(): ResearchResponse | null {
  if (!dailyDiscoveryCache || dailyDiscoveryCache.response.results.length === 0) {
    return null;
  }

  return cloneResearchResponse(dailyDiscoveryCache.response);
}
function writeDailyDiscoveryCache(response: ResearchResponse): void {
  if (response.results.length === 0) {
    return;
  }

  dailyDiscoveryCache = {
    ts: Date.now(),
    response: cloneResearchResponse(response),
  };
  globalThis.__research_daily_discovery_cache = dailyDiscoveryCache;
}
function isRecentHistoricalResult(result: Result): boolean {
  return result.tags.includes("近24h曾上榜");
}
function parseTranslations(raw: string): Record<Platform, string[]> {
  const parsed = JSON.parse(stripMarkdownFence(raw)) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("模型返回结构异常");
  }
  let declaredPlatforms = 0;
  const source = parsed as Partial<Record<Platform, unknown>>;
  const translations = createPlatformRecord<string[]>(() => []);
  for (const platform of PLATFORM_KEYS) {
    const value = source[platform];
    if (value === undefined) {
      continue;
    }
    if (!Array.isArray(value)) {
      throw new Error("模型返回结构异常");
    }
    declaredPlatforms += 1;
    if (!value.every((item) => typeof item === "string")) {
      throw new Error("模型返回结构异常");
    }
    const normalizedKeywords = [...new Set(value.map((item) => item.trim()).filter(Boolean))];
    if (platform === "github" && (normalizedKeywords.length < 3 || normalizedKeywords.length > 15)) {
      throw new Error("模型返回结构异常");
    }
    translations[platform] = normalizedKeywords;
  }
  if (declaredPlatforms < 1) {
    throw new Error("模型返回结构异常");
  }
  return translations;
}
function parseSummaryList(raw: string): string[] {
  const parsed = JSON.parse(stripMarkdownFence(raw)) as unknown;
  if (Array.isArray(parsed)) {
    if (!parsed.every((item) => typeof item === "string")) {
      throw new Error("模型返回结构异常");
    }
    return parsed;
  }

  if (
    parsed
    && typeof parsed === "object"
    && !Array.isArray(parsed)
    && Array.isArray((parsed as { summaries?: unknown }).summaries)
    && (parsed as { summaries: unknown[] }).summaries.every((item) => typeof item === "string")
  ) {
    return (parsed as { summaries: string[] }).summaries;
  }

  throw new Error("模型返回结构异常");
}
export async function translateQuery(query: string, signal?: AbortSignal): Promise<Record<Platform, string[]>> {
  const normalizedQuery = query.trim();
  if (!normalizedQuery) {
    throw new Error("query 不能为空");
  }
  const key = cacheKey(normalizedQuery);
  const cached = translationCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    const translations = createPlatformRecord((platform) => [...cached.translations[platform]]);
    translations.github = tightenGitHubKeywordsForNamedEntity(normalizedQuery, translations.github);
    return translations;
  }
  const rawText = await completeText({
    system: TRANSLATION_SYSTEM_PROMPT,
    user: normalizedQuery,
    maxTokens: 400,
    signal,
  });
  const translations = parseTranslations(rawText);
  translations.github = tightenGitHubKeywordsForNamedEntity(normalizedQuery, translations.github);
  translationCache.set(key, { ts: Date.now(), translations });
  return translations;
}
export async function summarizeResultsZh(
  results: Result[],
  signal?: AbortSignal,
): Promise<Map<string, string>> {
  const filteredResults = results.filter((result) => result.summary?.trim().length > 0);
  if (filteredResults.length === 0) {
    return new Map();
  }
  try {
    const rawText = await completeText({
      system: SUMMARY_ZH_SYSTEM_PROMPT,
      user: JSON.stringify(filteredResults.map((result) => result.summary)),
      maxTokens: 1200,
      signal,
    });
    const parsed = parseSummaryList(rawText);
    if (parsed.length !== filteredResults.length) {
      throw new Error("模型返回结构异常");
    }
    const summaries = parsed.map((item) => item.replace(/\s+/g, " ").trim());
    return new Map(
      filteredResults.flatMap((result, index) => {
        const summary = summaries[index];
        if (!summary || summary.length > 80) {
          return [];
        }
        return [[result.id, summary]];
      }),
    );
  } catch (error) {
    log.warn("[orchestrator] summarizeResultsZh 失败", error);
    return new Map();
  }
}
export async function runResearch(
  query: string,
  opts: { signal?: AbortSignal; limit?: number; mode?: ResearchMode } = {},
): Promise<ResearchResponse> {
  const normalizedQuery = query.trim();
  const startedAt = Date.now();
  let translations: Record<Platform, string[]>;
  if (opts.mode === "ai-growth") {
    translations = buildAiGrowthTranslations();
  } else if (opts.mode === "daily-discovery") {
    translations = buildDailyDiscoveryTranslations();
  } else {
    try {
      translations = await translateQuery(normalizedQuery, opts.signal);
    } catch (error) {
      if (opts.signal?.aborted || isAbortError(error)) {
        throw error;
      }

      log.warn("[orchestrator] translateQuery 失败，使用本地关键词降级", error);
      translations = buildFallbackTranslations(normalizedQuery);
    }
  }
  const enabled = REGISTERED_SOURCES.filter((source) => !source.isDisabled);
  const disabled = REGISTERED_SOURCES.filter((source) => source.isDisabled).map((source) => source.name);
  const settled = await Promise.allSettled(
    enabled.map((source) => source.search(translations[source.name] ?? [], { signal: opts.signal, limit: opts.limit, mode: opts.mode })),
  );
  if (opts.signal?.aborted) {
    throw new Error("aborted by user");
  }
  const results: Result[] = [];
  const perSourceCount = createPlatformRecord<number>(() => 0);
  const sourceErrors = createPlatformRecord<string>(() => "");
  enabled.forEach((source, index) => {
    const outcome = settled[index];
    if (outcome.status === "fulfilled") {
      results.push(...outcome.value);
      perSourceCount[source.name] = outcome.value.length;
      return;
    }
    const reason = outcome.reason;
    const message =
      reason instanceof SourceError
        ? reason.message
        : `${source.name} 未知错误: ${String(reason?.message ?? reason).slice(0, 200)}`;
    sourceErrors[source.name] = redact(message);
  });
  if (opts.mode === "daily-discovery" && results.length === 0) {
    const cached = readDailyDiscoveryCache();
    if (cached) {
      log.warn("[orchestrator] daily-discovery 失败，返回上次成功缓存", sourceErrors.github);
      return {
        ...cached,
        elapsedMs: Date.now() - startedAt,
      };
    }
  }
  const displayResults = opts.mode === "daily-discovery"
    ? await mergeRecentDiscoveryResults(results)
    : results;
  for (const platform of PLATFORM_KEYS) {
    perSourceCount[platform] = displayResults.filter((result) => result.platform === platform).length;
  }
  displayResults.sort((left, right) => {
    const leftHistorical = isRecentHistoricalResult(left);
    const rightHistorical = isRecentHistoricalResult(right);
    if (leftHistorical !== rightHistorical) {
      return leftHistorical ? 1 : -1;
    }
    return (right.metrics[0]?.value ?? 0) - (left.metrics[0]?.value ?? 0);
  });
  const summaryZhMap = opts.mode === "ai-growth" || opts.mode === "daily-discovery"
    ? new Map<string, string>()
    : await summarizeResultsZh(displayResults, opts.signal);
  if (opts.signal?.aborted) {
    throw new Error("aborted by user");
  }
  for (const result of displayResults) {
    const summaryZh = summaryZhMap.get(result.id);
    if (summaryZh) {
      result.summary_zh = summaryZh;
    }
  }
  let archivePath: string | null = null;
  if (!opts.signal?.aborted) {
    try {
      archivePath = await archive.save({ query: normalizedQuery, translations, results: displayResults, sources: enabled.map((source) => source.name) });
    } catch (error) {
      log.warn("[orchestrator] archive.save 失败", error);
    }
  }
  const response = {
    query: normalizedQuery,
    translations,
    results: displayResults,
    perSourceCount,
    sourceErrors,
    sourceDisabled: disabled,
    elapsedMs: Date.now() - startedAt,
    archivePath,
  };
  if (opts.mode === "daily-discovery") {
    writeDailyDiscoveryCache(response);
  }
  return response;
}
