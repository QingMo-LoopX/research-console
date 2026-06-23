import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs/promises";
import * as fsNode from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

vi.mock("server-only", () => ({}));

type TestPinnedItem = {
  id: string;
  platform: "github" | "huggingface" | "producthunt" | "hackernews" | "x" | "xiaohongshu";
  title: string;
  url: string;
  summary: string;
  summary_zh?: string;
  tags: string[];
  source_query: string;
  source_date: string;
};

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "rc-pin-"));
  process.env.FAVORITES_DIR = tmpDir;
  process.env.ARCHIVE_DIR = tmpDir;
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(tmpDir, { recursive: true, force: true });
  delete process.env.FAVORITES_DIR;
  delete process.env.ARCHIVE_DIR;
});

async function importPin() {
  vi.resetModules();
  return await import("../pin");
}

async function seedFile(name: string, items: TestPinnedItem[] = []) {
  await fs.writeFile(
    path.join(tmpDir, name),
    JSON.stringify({
      schema_version: 1,
      updated_at: new Date().toISOString(),
      count: items.length,
      items,
    }),
    "utf8",
  );
}

async function readStored(name: string) {
  return JSON.parse(await fs.readFile(path.join(tmpDir, name), "utf8")) as {
    schema_version: 1;
    updated_at: string;
    count: number;
    items: TestPinnedItem[];
  };
}

function item(id: string, overrides: Partial<TestPinnedItem> = {}): TestPinnedItem {
  const [platform] = id.split(":");
  return {
    id,
    platform: platform as TestPinnedItem["platform"],
    title: id.replace("github:", ""),
    url: `https://example.com/${encodeURIComponent(id)}`,
    summary: `summary for ${id}`,
    tags: ["TypeScript"],
    source_query: "Pin 查询",
    source_date: "2026-04-23",
    ...overrides,
  };
}

describe("pin storage", () => {
  it("GET 空文件返回空列表", async () => {
    const { readAll } = await importPin();
    await expect(readAll()).resolves.toEqual({ pinned: [], tried: [] });
  });

  it("POST happy 创建 pinned-items.json", async () => {
    const { addPinned } = await importPin();
    const pinnedItem = item("github:a/b");
    const result = await addPinned(pinnedItem);
    const stored = await readStored("pinned-items.json");

    expect(result).toEqual({ pinned: [pinnedItem], tried: [] });
    expect(stored.items).toEqual([pinnedItem]);
    expect(stored.count).toBe(1);
    expect(Date.now() - Date.parse(stored.updated_at)).toBeLessThan(5_000);
  });

  it("POST 同 id upsert 不重复追加", async () => {
    const { addPinned } = await importPin();
    await seedFile("pinned-items.json", [item("github:a/b", { title: "v1" })]);

    const result = await addPinned(item("github:a/b", { title: "v2" }));
    const stored = await readStored("pinned-items.json");

    expect(result.pinned).toHaveLength(1);
    expect(result.pinned[0]?.title).toBe("v2");
    expect(stored.items).toHaveLength(1);
    expect(stored.items[0]?.title).toBe("v2");
  });

  it("POST 非法 id 抛错", async () => {
    const { addPinned } = await importPin();
    await expect(addPinned(item("github:a/b", { id: "invalid-no-colon" }))).rejects.toThrow("id 非法（格式不匹配）");
  });

  it("markTried 把条目从待试原子移到已试", async () => {
    const { markTried } = await importPin();
    const first = item("github:a/b");
    const second = item("github:c/d");
    await seedFile("pinned-items.json", [first, second]);

    const result = await markTried(first.id);
    const pinnedStored = await readStored("pinned-items.json");
    const triedStored = await readStored("tried-items.json");

    expect(result).toEqual({ pinned: [second], tried: [first] });
    expect(pinnedStored.items).toEqual([second]);
    expect(triedStored.items).toEqual([first]);
    expect(Date.now() - Date.parse(pinnedStored.updated_at)).toBeLessThan(5_000);
    expect(Date.now() - Date.parse(triedStored.updated_at)).toBeLessThan(5_000);
  });

  it("DELETE happy 清空指定文件条目", async () => {
    const { removeItem } = await importPin();
    const pinnedItem = item("github:a/b");
    await seedFile("pinned-items.json", [pinnedItem]);

    const result = await removeItem(pinnedItem.id, "pinned");
    const stored = await readStored("pinned-items.json");

    expect(result).toEqual({ pinned: [], tried: [] });
    expect(stored.items).toEqual([]);
    expect(stored.count).toBe(0);
  });

  it("mutex 并发不会丢数据，且无锁对照组会丢", async () => {
    const { addPinned, readAll } = await importPin();
    const controlPath = path.join(tmpDir, "control.json");
    await fs.writeFile(
      controlPath,
      JSON.stringify({ schema_version: 1, updated_at: new Date().toISOString(), count: 0, items: [] }),
      "utf8",
    );

    let ready = 0;
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });

    async function unsafeAdd(next: TestPinnedItem) {
      const file = JSON.parse(await fs.readFile(controlPath, "utf8")) as {
        schema_version: 1;
        updated_at: string;
        count: number;
        items: TestPinnedItem[];
      };
      ready += 1;
      if (ready === 5) release();
      await barrier;
      file.items.push(next);
      file.count = file.items.length;
      file.updated_at = new Date().toISOString();
      await fs.writeFile(controlPath, JSON.stringify(file), "utf8");
    }

    const items = [
      item("github:a/1"),
      item("github:a/2"),
      item("github:a/3"),
      item("github:a/4"),
      item("github:a/5"),
    ];

    await Promise.all(items.map((next) => unsafeAdd(next)));
    const control = JSON.parse(await fs.readFile(controlPath, "utf8")) as { items: TestPinnedItem[] };
    expect(control.items.length).toBeLessThan(5);

    const writeSpy = vi.spyOn(fsNode.promises, "writeFile");
    const results = await Promise.all(items.map((next) => addPinned(next)));
    const state = await readAll();
    const stored = await readStored("pinned-items.json");
    const timestamps = writeSpy.mock.calls
      .filter(([filePath]) => typeof filePath === "string" && filePath.includes("pinned-items.json."))
      .map(([, content]) => typeof content === "string" ? JSON.parse(content).updated_at as string : "")
      .filter(Boolean);

    expect(results).toHaveLength(5);
    expect(state.pinned).toHaveLength(5);
    expect(new Set(state.pinned.map((entry) => entry.id))).toEqual(new Set(items.map((entry) => entry.id)));
    expect(stored.count).toBe(5);
    expect(timestamps).toHaveLength(5);
    for (let index = 1; index < timestamps.length; index += 1) {
      expect(Date.parse(timestamps[index]!)).toBeGreaterThan(Date.parse(timestamps[index - 1]!));
    }
  });

  it("exportToMarkdown 按状态导出 markdown", async () => {
    const { exportToMarkdown } = await importPin();
    await seedFile("pinned-items.json", [item("github:a/b"), item("github:c/d")]);
    await seedFile("tried-items.json", [item("github:e/f", { title: "tried" })]);

    const outputPath = await exportToMarkdown({ status: "to-try" });
    const markdown = await fs.readFile(outputPath, "utf8");

    expect(path.isAbsolute(outputPath)).toBe(true);
    expect(outputPath.endsWith(".md")).toBe(true);
    expect(markdown).toContain("type: pin-export");
    expect(markdown).toContain("filter_status: to-try");
    expect(markdown).toContain("count: 2");
    expect(markdown).toContain("## 📌 待试 (2)");
    expect(markdown).not.toContain("## 🏆 已试");
  });
});
