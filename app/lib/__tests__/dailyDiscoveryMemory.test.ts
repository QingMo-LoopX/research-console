import { beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

import type { Result } from "@/lib/shared/types";

vi.mock("server-only", () => ({}));

let tmpDir: string;
let archiveDir: string;

function result(id: string): Result {
  const title = id.replace("github:", "");
  return {
    id,
    platform: "github",
    title,
    subtitle: title.split("/")[0],
    url: `https://github.com/${title}`,
    summary: "Current trending repo",
    tags: [],
    metrics: [{ label: "stars today", value: 100, icon: "star" }],
    raw: null,
  };
}

async function importMemory() {
  vi.resetModules();
  process.env.ARCHIVE_DIR = archiveDir;
  return await import("../dailyDiscoveryMemory");
}

describe("dailyDiscoveryMemory", () => {
  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "rc-discovery-memory-"));
    archiveDir = path.join(tmpDir, "调研存档");
    await fs.mkdir(archiveDir, { recursive: true });
  });

  it("从近 24h 今日榜存档回填已经掉出瞬时榜的 GitHub 项目", async () => {
    const now = new Date("2026-06-16T18:00:00Z").getTime();
    const archivePath = path.join(archiveDir, "2026-06-16-今日星标异动榜.md");
    await fs.writeFile(
      archivePath,
      [
        "## GitHub",
        "",
        "- [Panniantong/Agent-Reach](https://github.com/Panniantong/Agent-Reach) ⭐31400 🍴2520 · Give your AI agent eyes to see the entire internet.",
      ].join("\n"),
      "utf8",
    );
    await fs.utimes(archivePath, new Date(now - 60_000), new Date(now - 60_000));

    const { mergeRecentDiscoveryResults } = await importMemory();
    const merged = await mergeRecentDiscoveryResults([result("github:current/repo")], now);

    const historical = merged.find((item) => item.id === "github:Panniantong/Agent-Reach");
    expect(historical).toBeTruthy();
    expect(historical?.tags).toContain("近24h曾上榜");
    expect(historical?.insight?.signal).toContain("当前未在瞬时榜");
    expect(historical?.insight?.reason).toBe("Give your AI agent eyes to see the entire internet.");
    expect(merged.find((item) => item.id === "github:current/repo")?.tags).not.toContain("近24h曾上榜");
  });
});
