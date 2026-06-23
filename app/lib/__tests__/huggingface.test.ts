import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const fetchMock = vi.fn();

async function importSource() {
  vi.resetModules();
  vi.stubGlobal("fetch", fetchMock);
  return await import("../sources/huggingface");
}

describe("HuggingFaceSource.search", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("daily-discovery 模式解析 Hugging Face Trending", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        recentlyTrending: [
          {
            repoData: {
              id: "mem0ai/mem0",
              repoType: "model",
              downloads: 12345,
              likes: 678,
              lastModified: "2026-06-16T00:00:00.000Z",
              pipeline_tag: "text-generation",
              tags: ["agents"],
            },
          },
        ],
      }),
    });

    const { HuggingFaceSource } = await importSource();
    const results = await new HuggingFaceSource().search([], { mode: "daily-discovery", limit: 10 });

    expect(fetchMock).toHaveBeenCalledWith("https://huggingface.co/api/trending", expect.any(Object));
    expect(results[0]).toMatchObject({
      id: "huggingface:mem0ai/mem0",
      platform: "huggingface",
      title: "mem0ai/mem0",
      url: "https://huggingface.co/mem0ai/mem0",
      tags: ["model", "text-generation", "agents"],
      metrics: [
        { label: "downloads", value: 12345, icon: "eye" },
        { label: "likes", value: 678, icon: "heart" },
      ],
    });
    expect(results[0]?.insight?.signal).toBe("downloads 12,345 · likes 678");
  });

  it("非 daily-discovery 模式不请求外部接口", async () => {
    const { HuggingFaceSource } = await importSource();
    const results = await new HuggingFaceSource().search(["agent"]);

    expect(results).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
