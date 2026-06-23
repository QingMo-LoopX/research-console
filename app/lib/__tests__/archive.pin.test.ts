import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

vi.mock("server-only", () => ({}));

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "rc-archive-pin-"));
  process.env.ARCHIVE_DIR = tmpDir;
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function importPin() {
  vi.resetModules();
  return await import("../archive.pin");
}

async function seedArchive(basename: string, withPinned = false): Promise<string> {
  const archivePath = path.join(tmpDir, basename);
  const frontmatter = withPinned
    ? "---\nquery: x\ndate: 2026-04-22\npinned_session: true\n---\n\nbody\n"
    : "---\nquery: x\ndate: 2026-04-22\n---\n\nbody\n";
  await fs.writeFile(archivePath, frontmatter, "utf8");
  return archivePath;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

describe("archive.pin", () => {
  it("case 1a: Pin 后重命名并写入 frontmatter", async () => {
    const { pin } = await importPin();
    const originalPath = await seedArchive("2026-04-22-foo.md");

    const result = await pin("2026-04-22-foo.md");

    expect(result).toMatchObject({
      basename: "📌-2026-04-22-foo.md",
      pinned: true,
    });
    expect(result.archivePath).toBe(path.join(tmpDir, "📌-2026-04-22-foo.md"));
    expect(await exists(originalPath)).toBe(false);
    const pinnedText = await fs.readFile(result.archivePath, "utf8");
    expect(pinnedText).toContain("pinned_session: true\n");
  });

  it("case 1b: Un-Pin 后恢复文件名并移除 frontmatter", async () => {
    const { unpin } = await importPin();
    const originalPath = await seedArchive("📌-2026-04-22-foo.md", true);

    const result = await unpin("📌-2026-04-22-foo.md");

    expect(result).toMatchObject({
      basename: "2026-04-22-foo.md",
      pinned: false,
    });
    expect(result.archivePath).toBe(path.join(tmpDir, "2026-04-22-foo.md"));
    expect(await exists(originalPath)).toBe(false);
    const unpinnedText = await fs.readFile(result.archivePath, "utf8");
    expect(unpinnedText).not.toContain("pinned_session: true");
  });

  it("case 1c: 已在目标态时幂等 no-op", async () => {
    const { pin, unpin } = await importPin();
    const pinnedPath = await seedArchive("📌-2026-04-22-foo.md", true);
    const unpinnedPath = await seedArchive("2026-04-22-bar.md");

    await expect(pin("📌-2026-04-22-foo.md")).resolves.toEqual({
      basename: "📌-2026-04-22-foo.md",
      archivePath: pinnedPath,
      pinned: true,
    });
    await expect(unpin("2026-04-22-bar.md")).resolves.toEqual({
      basename: "2026-04-22-bar.md",
      archivePath: unpinnedPath,
      pinned: false,
    });
    expect(await exists(pinnedPath)).toBe(true);
    expect(await exists(unpinnedPath)).toBe(true);
  });

  it("case 2: 越权或非法 basename 被拒绝", async () => {
    const { validateBasename } = await importPin();

    expect(() => validateBasename("../etc/passwd")).toThrow("basename 非法");
    expect(() => validateBasename("/absolute.md")).toThrow("basename 非法");
    expect(() => validateBasename("foo\0bar.md")).toThrow("basename 非法");
    expect(() => validateBasename("invalid-format.txt")).toThrow("basename 非法");
  });

  it("case 3: Pin 目标重名时复用递增后缀", async () => {
    const { pin } = await importPin();
    await seedArchive("2026-04-22-foo.md");
    await seedArchive("📌-2026-04-22-foo.md", true);

    const result = await pin("2026-04-22-foo.md");

    expect(result.basename).toBe("📌-2026-04-22-foo-2.md");
    expect(result.archivePath).toBe(path.join(tmpDir, "📌-2026-04-22-foo-2.md"));
    expect(await exists(result.archivePath)).toBe(true);
  });

  it("case 4: frontmatter 缺失时不产生部分重命名状态", async () => {
    const { pin } = await importPin();
    const originalPath = path.join(tmpDir, "2026-04-22-nofm.md");
    await fs.writeFile(originalPath, "just body text", "utf8");

    await expect(pin("2026-04-22-nofm.md")).rejects.toThrow("archive 文件格式异常");

    expect(await exists(originalPath)).toBe(true);
    expect(await fs.readFile(originalPath, "utf8")).toBe("just body text");
    expect(await exists(path.join(tmpDir, "📌-2026-04-22-nofm.md"))).toBe(false);
  });
});
