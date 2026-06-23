import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Result } from "@/lib/shared/types";

vi.mock("server-only", () => ({}));

const createMessageMock = vi.fn();
const githubSearchMock = vi.hoisted(() => vi.fn());
const huggingFaceSearchMock = vi.hoisted(() => vi.fn());
const hackerNewsSearchMock = vi.hoisted(() => vi.fn());
const productHuntSearchMock = vi.hoisted(() => vi.fn());
const archiveSaveMock = vi.hoisted(() => vi.fn());
const mergeRecentDiscoveryResultsMock = vi.hoisted(() => vi.fn());
const fetchMock = vi.hoisted(() => vi.fn());
const anthropicFixtureKey = ["test", "anthropic", "key"].join("-");
const openRouterFixtureKey = ["test", "openrouter", "key"].join("-");

vi.mock("@anthropic-ai/sdk", () => ({
  default: class MockAnthropic {
    messages = { create: createMessageMock };
  },
}));

vi.mock("@/lib/archive", () => ({
  save: archiveSaveMock,
}));

vi.mock("@/lib/dailyDiscoveryMemory", () => ({
  mergeRecentDiscoveryResults: mergeRecentDiscoveryResultsMock,
}));

vi.mock("@/lib/sources/github", () => ({
  GitHubSource: class MockGitHubSource {
    name = "github" as const;
    displayName = "GitHub";
    isDisabled = false;

    search = githubSearchMock;
  },
}));

vi.mock("@/lib/sources/huggingface", () => ({
  HuggingFaceSource: class MockHuggingFaceSource {
    name = "huggingface" as const;
    displayName = "Hugging Face";
    isDisabled = false;

    search = huggingFaceSearchMock;
  },
}));

vi.mock("@/lib/sources/producthunt", () => ({
  ProductHuntSource: class MockProductHuntSource {
    name = "producthunt" as const;
    displayName = "Product Hunt";
    isDisabled = true;

    search = productHuntSearchMock;
  },
}));

vi.mock("@/lib/sources/hackernews", () => ({
  HackerNewsSource: class MockHackerNewsSource {
    name = "hackernews" as const;
    displayName = "Hacker News";
    isDisabled = false;

    search = hackerNewsSearchMock;
  },
}));

vi.mock("@/lib/sources/x", () => ({
  XSource: class MockXSource {
    name = "x" as const;
    displayName = "X";
    isDisabled = true;

    async search(): Promise<never> {
      throw new Error("XSource should not be called when disabled");
    }
  },
}));

function buildResult(id: string, summary: string): Result {
  return {
    id,
    platform: "github",
    title: id,
    url: `https://example.com/${id}`,
    summary,
    tags: [],
    metrics: [{ label: "stars", value: 1 }],
    raw: null,
  };
}

async function importOrchestrator() {
  vi.resetModules();
  process.env.ANTHROPIC_API_KEY = anthropicFixtureKey;
  return await import("../orchestrator");
}

describe("orchestrator", () => {
  beforeEach(() => {
    createMessageMock.mockReset();
    githubSearchMock.mockReset();
    huggingFaceSearchMock.mockReset();
    huggingFaceSearchMock.mockResolvedValue([]);
    hackerNewsSearchMock.mockReset();
    hackerNewsSearchMock.mockResolvedValue([]);
    productHuntSearchMock.mockReset();
    mergeRecentDiscoveryResultsMock.mockReset();
    mergeRecentDiscoveryResultsMock.mockImplementation(async (results: Result[]) => results);
    archiveSaveMock.mockReset();
    archiveSaveMock.mockResolvedValue(null);
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    delete process.env.MODEL_PROVIDER;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_MODEL;
    delete process.env.OPENROUTER_BASE_URL;
    delete (globalThis as { __research_daily_discovery_cache?: unknown }).__research_daily_discovery_cache;
  });

  it("为 PRD写作工具 这类 query 保留原始中文片段关键词", async () => {
    createMessageMock.mockResolvedValue({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            github: ['"PRD generator"', '"PRD template"', "PRD 工具"],
            x: ['"PRD generator"'],
            xiaohongshu: [],
            producthunt: [],
          }),
        },
      ],
    });

    const { translateQuery } = await importOrchestrator();
    const translations = await translateQuery("PRD写作工具");

    expect(translations.github).toEqual(expect.arrayContaining([
      '"PRD generator"',
      '"PRD template"',
      "PRD",
      "PRD写作工具",
      "PRD写作",
      "PRD工具",
    ]));
  });

  it("英文专有名词短语不拆成单词级 GitHub 关键词，避免 Product/Hunt 这类泛词污染", async () => {
    createMessageMock.mockResolvedValue({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            github: ['"Product Hunt"', "Product Hunt API", "Product", "Hunt", "product launch"],
            x: ["Product Hunt"],
            xiaohongshu: [],
            producthunt: [],
          }),
        },
      ],
    });

    const { translateQuery } = await importOrchestrator();
    const translations = await translateQuery("Product Hunt");

    expect(translations.github).toEqual(expect.arrayContaining(['"Product Hunt"', "Product Hunt", "ProductHunt", "producthunt", "Product Hunt API"]));
    expect(translations.github).not.toContain("Product");
    expect(translations.github).not.toContain("Hunt");
    expect(translations.github).not.toContain("product launch");
  });

  it("丢弃超过 80 字符的 summary_zh，但保留合法摘要", async () => {
    const validSummary = "帮助团队快速理解项目定位和解决问题的中文摘要";
    const overlongSummary = "超长摘要".repeat(21);

    createMessageMock.mockResolvedValue({
      content: [
        {
          type: "text",
          text: JSON.stringify([validSummary, overlongSummary]),
        },
      ],
    });

    const { summarizeResultsZh } = await importOrchestrator();
    const summaries = await summarizeResultsZh([
      buildResult("github:valid/repo", "Valid English summary"),
      buildResult("github:long/repo", "Another English summary"),
    ]);

    expect(summaries.get("github:valid/repo")).toBe(validSummary);
    expect(summaries.has("github:long/repo")).toBe(false);
  });

  it("翻译上游失败时使用本地关键词降级完成调研", async () => {
    const fallbackResult = buildResult("github:nblm/skill", "NBLM skill project");

    createMessageMock.mockRejectedValue(new Error("502 upstream_error"));
    githubSearchMock.mockResolvedValue([fallbackResult]);

    const { runResearch } = await importOrchestrator();
    const response = await runResearch("nblm skill", { limit: 1 });

    expect(githubSearchMock).toHaveBeenCalledWith(
      expect.arrayContaining(['"nblm skill"', "nblm", "skill"]),
      expect.objectContaining({ limit: 1 }),
    );
    expect(response.results).toEqual([fallbackResult]);
    expect(response.perSourceCount.github).toBe(1);
    expect(response.sourceErrors.github).toBe("");
  });

  it("MODEL_PROVIDER=openrouter 时用 OpenRouter chat completions 翻译关键词", async () => {
    process.env.MODEL_PROVIDER = "openrouter";
    process.env.OPENROUTER_API_KEY = openRouterFixtureKey;
    process.env.OPENROUTER_MODEL = "openai/gpt-4o-mini";
    process.env.OPENROUTER_BASE_URL = "https://openrouter.example/api/v1";
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                github: ['"research console"', '"agent console"', "调研控制台"],
                x: ['"research console"'],
                xiaohongshu: [],
                producthunt: [],
              }),
            },
          },
        ],
      }),
    });

    const { translateQuery } = await importOrchestrator();
    const translations = await translateQuery("openrouter provider");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://openrouter.example/api/v1/chat/completions",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: `Bearer ${openRouterFixtureKey}`,
          "Content-Type": "application/json",
        }),
        body: expect.stringContaining("\"model\":\"openai/gpt-4o-mini\""),
      }),
    );
    expect(fetchMock.mock.calls[0]?.[1]?.body).toContain("\"response_format\":{\"type\":\"json_object\"}");
    expect(translations.github).toEqual(expect.arrayContaining(['"research console"', '"agent console"', "调研控制台"]));
  });

  it("MODEL_PROVIDER=openrouter 时用 OpenRouter chat completions 生成中文摘要", async () => {
    process.env.MODEL_PROVIDER = "openrouter";
    process.env.OPENROUTER_API_KEY = openRouterFixtureKey;
    process.env.OPENROUTER_MODEL = "openai/gpt-4o-mini";
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({ summaries: ["帮助团队发现相关开源项目"] }),
            },
          },
        ],
      }),
    });

    const { summarizeResultsZh } = await importOrchestrator();
    const summaries = await summarizeResultsZh([
      buildResult("github:open/router", "Find relevant open source projects"),
    ]);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://openrouter.ai/api/v1/chat/completions",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: `Bearer ${openRouterFixtureKey}`,
        }),
        body: expect.stringContaining("\"model\":\"openai/gpt-4o-mini\""),
      }),
    );
    expect(summaries.get("github:open/router")).toBe("帮助团队发现相关开源项目");
  });

  it("ai-growth 模式跳过模型翻译与摘要并传递固定 AI 关键词与 limit", async () => {
    const growthResult = buildResult("github:fresh/ai-agent", "AI agent framework");
    githubSearchMock.mockResolvedValue([growthResult]);

    const { runResearch } = await importOrchestrator();
    const response = await runResearch("AI 相关增长项目 Top 100", { limit: 100, mode: "ai-growth" });

    expect(createMessageMock).not.toHaveBeenCalled();
    expect(githubSearchMock).toHaveBeenCalledWith(
      expect.arrayContaining(['"artificial intelligence"', '"AI agent"', "LLM", "RAG"]),
      expect.objectContaining({ limit: 100, mode: "ai-growth" }),
    );
    expect(response.results).toEqual([growthResult]);
    expect(response.translations.github).toEqual(expect.arrayContaining(["AI"]));
  });

  it("daily-discovery 模式跳过模型翻译与摘要并传递无关键词发现模式", async () => {
    const discoveryResult = buildResult("github:openai/codex", "Lightweight coding agent");
    githubSearchMock.mockResolvedValue([discoveryResult]);

    const { runResearch } = await importOrchestrator();
    const response = await runResearch("今日星标异动榜", { limit: 25, mode: "daily-discovery" });

    expect(createMessageMock).not.toHaveBeenCalled();
    expect(githubSearchMock).toHaveBeenCalledWith(
      expect.arrayContaining(["GitHub Trending", "daily", "stars today"]),
      expect.objectContaining({ limit: 25, mode: "daily-discovery" }),
    );
    expect(response.results).toEqual([discoveryResult]);
    expect(response.translations.github).toEqual(["GitHub Trending", "daily", "stars today"]);
    expect(mergeRecentDiscoveryResultsMock).toHaveBeenCalledWith([discoveryResult]);
  });

  it("daily-discovery source 失败时返回上次成功缓存，避免切回页面后清空榜单", async () => {
    const discoveryResult = buildResult("github:openai/codex", "Lightweight coding agent");
    githubSearchMock.mockResolvedValueOnce([discoveryResult]);

    const { runResearch } = await importOrchestrator();
    const firstResponse = await runResearch("今日星标异动榜", { limit: 25, mode: "daily-discovery" });

    githubSearchMock.mockRejectedValueOnce(new Error("fetch failed"));
    const secondResponse = await runResearch("今日星标异动榜", { limit: 25, mode: "daily-discovery" });

    expect(firstResponse.results).toEqual([discoveryResult]);
    expect(secondResponse.results).toEqual([discoveryResult]);
    expect(secondResponse.perSourceCount.github).toBe(1);
    expect(secondResponse.sourceErrors.github).toBe("");
  });
});
