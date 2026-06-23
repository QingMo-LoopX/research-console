import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const fetchMock = vi.fn();

async function importSource() {
  vi.resetModules();
  vi.stubGlobal("fetch", fetchMock);
  return await import("../sources/hackernews");
}

describe("HackerNewsSource.search", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("daily-discovery 模式抓取 Show HN 列表与 item 详情", async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [101, 102],
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          id: 101,
          by: "founder",
          time: 1781568000,
          title: "Show HN: Tiny Agent Console",
          url: "https://example.com/agent",
          score: 321,
          descendants: 45,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          id: 102,
          by: "maker",
          time: 1781567000,
          title: "Show HN: Quiet Dev Tool",
          score: 120,
          kids: [1, 2],
        }),
      });

    const { HackerNewsSource } = await importSource();
    const results = await new HackerNewsSource().search([], { mode: "daily-discovery", limit: 2 });

    expect(fetchMock).toHaveBeenCalledWith("https://hacker-news.firebaseio.com/v0/showstories.json", expect.any(Object));
    expect(results[0]).toMatchObject({
      id: "hackernews:101",
      platform: "hackernews",
      title: "Show HN: Tiny Agent Console",
      url: "https://example.com/agent",
      discussionUrl: "https://news.ycombinator.com/item?id=101",
      summary: "example.com",
      tags: ["Show HN", "example.com"],
      metrics: [
        { label: "points", value: 321, icon: "star" },
        { label: "comments", value: 45, icon: "message" },
      ],
    });
    expect(results[0]?.insight?.signal).toBe("321 points · 45 comments");
    expect(results[0]?.insight?.reason).toBe("它是什么：面向 AI agent 或开发者工作流的工具。可挖掘点：看 agent 调试、运行监控、工具调用和开发者控制台需求。");
  });

  it("从 Show HN 标题中拆出项目名和卖点，避免每张卡只替换域名", async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [201],
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          id: 201,
          by: "maker",
          time: 1781568000,
          title: "Show HN: Trace – Offline Mac meeting transcripts you can flag mid-call",
          url: "https://traceapp.info",
          score: 202,
          descendants: 82,
        }),
      });

    const { HackerNewsSource } = await importSource();
    const results = await new HackerNewsSource().search([], { mode: "daily-discovery", limit: 1 });

    expect(results[0]?.insight?.reason).toBe(
      "它是什么：Trace 是本地优先的会议转录与重点标记工具。可挖掘点：看隐私、本地 AI、会议中标记和会后整理工作流是否有刚需。",
    );
    expect(results[0]?.insight?.reason).not.toContain("traceapp.info 在 Show HN");
  });

  it("对无分隔符标题也给出垂直领域判断，而不是只复述标题", async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [301],
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          id: 301,
          by: "metiscus",
          time: 1781568000,
          title: "Show HN: I am building a map of people who lived in the Roman Empire",
          url: "https://new.roman-names.com",
          score: 207,
          descendants: 48,
        }),
      });

    const { HackerNewsSource } = await importSource();
    const results = await new HackerNewsSource().search([], { mode: "daily-discovery", limit: 1 });

    expect(results[0]?.insight?.reason).toBe(
      "它是什么：围绕人物、地点和历史数据的互动地图 / 数据浏览器。可挖掘点：看垂直数据集、地图可视化和教育/研究场景能否形成小众产品机会。",
    );
  });

  it("非 daily-discovery 模式不请求外部接口", async () => {
    const { HackerNewsSource } = await importSource();
    const results = await new HackerNewsSource().search(["agent"]);

    expect(results).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
