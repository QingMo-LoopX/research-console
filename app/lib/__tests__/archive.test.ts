import { describe, it, expect, vi, beforeEach } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

vi.mock("server-only", () => ({}));

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "rc-archive-"));
  process.env.ARCHIVE_DIR = tmpDir;
});

async function importArchive() {
  vi.resetModules();
  return await import("../archive");
}

describe("archive.save", () => {
  it("生成中英文混合 slug 文件名", async () => {
    const { save } = await importArchive();
    const out = await save({
      query: "找一个 LLM agent framework",
      translations: {
        github: ["llm"],
        huggingface: [],
        producthunt: [],
        hackernews: [],
        x: [],
        xiaohongshu: [],
      },
      results: [],
      sources: ["github"],
    });
    expect(out).toMatch(/找一个-LLM-agent-framework\.md$/);
    await fs.rm(tmpDir, { recursive: true });
  });

  it("frontmatter 包含扁平的 keyword_translations_* 字段", async () => {
    const { save } = await importArchive();
    const out = await save({
      query: "x",
      translations: {
        github: ["a"],
        huggingface: [],
        producthunt: [],
        hackernews: [],
        x: ["b"],
        xiaohongshu: [],
      },
      results: [],
      sources: ["github", "x"],
    });
    const content = await fs.readFile(out, "utf-8");
    expect(content).toMatch(/keyword_translations_github:/);
    expect(content).toMatch(/keyword_translations_x:/);
    expect(content).not.toMatch(/^keyword_translations:\s*\n\s*github:/m);
    await fs.rm(tmpDir, { recursive: true });
  });

  it("atomic write 完成后 .tmp 文件不存在", async () => {
    const { save } = await importArchive();
    await save({
      query: "test",
      translations: {
        github: [],
        huggingface: [],
        producthunt: [],
        hackernews: [],
        x: [],
        xiaohongshu: [],
      },
      results: [],
      sources: [],
    });
    const files = await fs.readdir(tmpDir);
    expect(files.find((f) => f.endsWith(".tmp"))).toBeUndefined();
    await fs.rm(tmpDir, { recursive: true });
  });

  it("按结果分层输出 archive 小节", async () => {
    const { save } = await importArchive();
    const out = await save({
      query: "PRD 写作工具",
      translations: {
        github: ["PRD generator"],
        huggingface: [],
        producthunt: [],
        hackernews: [],
        x: [],
        xiaohongshu: [],
      },
      results: [
        {
          id: "github:direct/repo",
          platform: "github",
          layer: "direct",
          title: "direct/repo",
          url: "https://example.com/direct",
          summary: "Template for creating a Product Requirement Document",
          tags: [],
          metrics: [{ label: "stars", value: 10 }],
          raw: null,
        },
        {
          id: "github:workflow/repo",
          platform: "github",
          layer: "workflow",
          title: "workflow/repo",
          url: "https://example.com/workflow",
          summary: "Workflow for generating PRDs and tech designs",
          tags: [],
          metrics: [{ label: "stars", value: 8 }],
          raw: null,
        },
      ],
      sources: ["github"],
    });
    const content = await fs.readFile(out, "utf-8");
    expect(content).toMatch(/### 直接 PRD 工具/);
    expect(content).toMatch(/### 工作流 \/ 模板 \/ Agent/);
    await fs.rm(tmpDir, { recursive: true });
  });
});
