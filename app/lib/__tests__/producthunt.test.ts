import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const fetchMock = vi.fn();
const productHuntFixtureToken = ["test", "token"].join("-");

async function importSource(token?: string) {
  vi.resetModules();
  if (token) {
    process.env.PRODUCT_HUNT_TOKEN = token;
  } else {
    delete process.env.PRODUCT_HUNT_TOKEN;
  }
  vi.stubGlobal("fetch", fetchMock);
  return await import("../sources/producthunt");
}

describe("ProductHuntSource.search", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("未配置 PRODUCT_HUNT_TOKEN 时标记为 disabled", async () => {
    const { ProductHuntSource } = await importSource();
    const source = new ProductHuntSource();

    expect(source.isDisabled).toBe(true);
  });

  it("配置 token 后用 GraphQL 解析今日发布", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          posts: {
            edges: [
              {
                node: {
                  id: "post-1",
                  name: "Agent Reach",
                  tagline: "Give your AI agent eyes to see the internet",
                  url: "https://www.producthunt.com/posts/agent-reach",
                  website: "https://agent-reach.example",
                  votesCount: 456,
                  commentsCount: 23,
                  featuredAt: "2026-06-16T00:00:00Z",
                  topics: {
                    edges: [{ node: { name: "Artificial Intelligence" } }],
                  },
                },
              },
            ],
          },
        },
      }),
    });

    const { ProductHuntSource } = await importSource(productHuntFixtureToken);
    const source = new ProductHuntSource();
    const results = await source.search([], { mode: "daily-discovery", limit: 10 });

    expect(source.isDisabled).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.producthunt.com/v2/api/graphql",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: `Bearer ${productHuntFixtureToken}`,
          "Content-Type": "application/json",
        }),
      }),
    );
    expect(results[0]).toMatchObject({
      id: "producthunt:post-1",
      platform: "producthunt",
      title: "Agent Reach",
      url: "https://agent-reach.example",
      tags: ["Artificial Intelligence"],
      metrics: [
        { label: "votes", value: 456, icon: "star" },
        { label: "comments", value: 23, icon: "message" },
      ],
    });
    expect(results[0]?.insight?.signal).toBe("456 votes · 23 comments");
  });
});
