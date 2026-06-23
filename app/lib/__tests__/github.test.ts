import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const fetchMock = vi.fn();

function createRepo(input: {
  full_name: string;
  description: string | null;
  stars: number;
  topics?: string[];
  pushed_at?: string | null;
}): Record<string, unknown> {
  return {
    full_name: input.full_name,
    html_url: `https://github.com/${input.full_name}`,
    description: input.description,
    language: "TypeScript",
    topics: input.topics ?? [],
    stargazers_count: input.stars,
    forks_count: Math.floor(input.stars / 10),
    pushed_at: input.pushed_at === undefined ? "2026-04-22T00:00:00Z" : input.pushed_at,
    owner: { login: input.full_name.split("/")[0] },
    name: input.full_name.split("/")[1],
  };
}

async function importGitHubSource() {
  vi.resetModules();
  process.env.GITHUB_TOKEN = ["test", "github", "token"].join("-");
  vi.stubGlobal("fetch", fetchMock);
  return await import("../sources/github");
}

describe("GitHubSource.search", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete process.env.GITHUB_TOKEN;
  });

  it("过滤与关键词零重叠的高星噪音结果", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        items: [
          createRepo({
            full_name: "noise/Some-Many-Books",
            description: "个人收藏书籍列表",
            stars: 20000,
          }),
          createRepo({
            full_name: "opulo-inc/prd-template",
            description: "Template for creating a Product Requirement Document",
            stars: 24,
          }),
        ],
      }),
    });

    const { GitHubSource } = await importGitHubSource();
    const source = new GitHubSource();
    const results = await source.search(['"PRD template"', '"product requirements document"'], {
      limit: 10,
    });

    expect(results.map((result) => result.title)).toEqual(["opulo-inc/prd-template"]);
    expect(fetchMock).toHaveBeenCalled();
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("in:name,description");
  });

  it("未显式传 limit 时不再截断为 top10，并默认抓取更多候选", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        items: [
          createRepo({
            full_name: "alpha/prd-template",
            description: "Template for creating a Product Requirement Document",
            stars: 120,
          }),
          createRepo({
            full_name: "beta/prd-generator",
            description: "PRD generator for software teams",
            stars: 110,
          }),
          createRepo({
            full_name: "gamma/prd-writer",
            description: "Tool to write product requirement documents",
            stars: 100,
          }),
        ],
      }),
    });

    const { GitHubSource } = await importGitHubSource();
    const source = new GitHubSource();
    const results = await source.search(["PRD"]);

    expect(results.map((result) => result.title)).toEqual([
      "alpha/prd-template",
      "beta/prd-generator",
      "gamma/prd-writer",
    ]);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("per_page=20");
  });

  it("过滤 3 年以上未更新的 repo；无 pushed_at / 格式异常保守保留", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        items: [
          createRepo({
            full_name: "fresh/active-prd-tool",
            description: "PRD writer recently updated",
            stars: 100,
            pushed_at: "2026-01-01T00:00:00Z", // 最近 1 年内
          }),
          createRepo({
            full_name: "stale/old-prd-tool",
            description: "A PRD tool last updated long ago",
            stars: 500,
            pushed_at: "2020-01-01T00:00:00Z", // 超 3 年
          }),
          createRepo({
            full_name: "missing-ts/prd-without-timestamp",
            description: "PRD library with missing timestamp",
            stars: 50,
            pushed_at: null, // 保守保留
          }),
        ],
      }),
    });

    const { GitHubSource } = await importGitHubSource();
    const source = new GitHubSource();
    const results = await source.search(["PRD"]);

    const titles = results.map((r) => r.title);
    expect(titles).toContain("fresh/active-prd-tool");
    expect(titles).toContain("missing-ts/prd-without-timestamp");
    expect(titles).not.toContain("stale/old-prd-tool");
  });

  it("全部 repo 都 >3 年时，降级回退到 ranked（不返回空数组）", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        items: [
          createRepo({
            full_name: "old/legacy-prd-lib-1",
            description: "Classic PRD library from 2018",
            stars: 3000,
            pushed_at: "2018-03-01T00:00:00Z",
          }),
          createRepo({
            full_name: "old/legacy-prd-lib-2",
            description: "Another classic PRD lib",
            stars: 2500,
            pushed_at: "2019-06-15T00:00:00Z",
          }),
        ],
      }),
    });

    const { GitHubSource } = await importGitHubSource();
    const source = new GitHubSource();
    const results = await source.search(["PRD"]);

    // 兜底：全部 >3 年时，fresh=[] → 降级回退到 ranked，保证给用户看到结果而非空
    expect(results.map((r) => r.title)).toEqual(["old/legacy-prd-lib-1", "old/legacy-prd-lib-2"]);
  });

  it("给结果打上分层标签，区分直接工具和工作流仓库", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        items: [
          createRepo({
            full_name: "tool/prd-writer",
            description: "A PRD writer for product teams",
            stars: 90,
          }),
          createRepo({
            full_name: "workflow/vibe-coding-prompt-template",
            description: "Templates and workflow for generating PRDs, Tech Designs, and MVPs using AI agents",
            stars: 80,
            topics: ["workflow", "agentic-ai"],
          }),
        ],
      }),
    });

    const { GitHubSource } = await importGitHubSource();
    const source = new GitHubSource();
    const results = await source.search(['"PRD writer"', '"PRD workflow"'], {
      limit: 10,
    });

    expect(results.find((result) => result.title === "tool/prd-writer")?.layer).toBe("direct");
    expect(results.find((result) => result.title === "workflow/vibe-coding-prompt-template")?.layer).toBe("workflow");
  });

  it("ai-growth 模式按近 90 天创建项目查询并返回最多 100 条候选", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-16T12:00:00Z"));
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        items: [
          {
            ...createRepo({
              full_name: "fresh/ai-agent",
              description: "AI agent framework",
              stars: 300,
            }),
            created_at: "2026-06-01T00:00:00Z",
          },
        ],
      }),
    });

    const { GitHubSource } = await importGitHubSource();
    const source = new GitHubSource();
    const results = await source.search(['"AI agent"'], { limit: 100, mode: "ai-growth" });
    const url = String(fetchMock.mock.calls[0]?.[0]);

    expect(url).toContain("created:>=2026-03-18");
    expect(url).toContain("per_page=100");
    expect(results[0]?.timestamp).toBe("2026-06-01T00:00:00Z");
    expect(results[0]?.layer).toBeUndefined();
  });

  it("daily-discovery 模式解析 GitHub Trending 并以今日新增星标为主指标", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => `
        <article class="Box-row">
          <h2 class="h3 lh-condensed">
            <a href="/openai/codex">
              <span>openai</span> / codex
            </a>
          </h2>
          <p class="col-9 color-fg-muted my-1 pr-4">
            Lightweight coding agent
          </p>
          <span itemprop="programmingLanguage">TypeScript</span>
          <a href="/openai/codex/stargazers">
            <svg></svg>
            12,345
          </a>
          <a href="/openai/codex/forks">
            <svg></svg>
            678
          </a>
          <span>1,234 stars today</span>
        </article>
      `,
    });

    const { GitHubSource } = await importGitHubSource();
    const source = new GitHubSource();
    const results = await source.search([], { limit: 25, mode: "daily-discovery" });
    const url = String(fetchMock.mock.calls[0]?.[0]);

    expect(url).toBe("https://github.com/trending?since=daily");
    expect(results[0]?.title).toBe("openai/codex");
    expect(results[0]?.summary).toBe("Lightweight coding agent");
    expect(results[0]?.tags).toEqual(["TypeScript"]);
    expect(results[0]?.insight).toEqual({
      signal: "今日新增 1,234 stars · 总星标 12,345 · forks 678",
      reason: "Lightweight coding agent",
      verdict: "优先点开",
    });
    expect(results[0]?.metrics).toEqual([
      { label: "stars today", value: 1234, icon: "star" },
      { label: "stars", value: 12345, icon: "star" },
      { label: "forks", value: 678, icon: "git-fork" },
    ]);
  });
});
