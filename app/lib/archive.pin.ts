import "server-only";

import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

import { resolveFinalPath } from "@/lib/archive";
import { config } from "@/lib/config";
import { log } from "@/lib/log";

const PIN_PREFIX = "📌-";
const BASENAME_RE = /^(?:📌-)?\d{4}-\d{2}-\d{2}-[\w\u4e00-\u9fa5-]+(?:-\d+)?\.md$/;

export interface PinResult {
  basename: string;
  archivePath: string;
  pinned: boolean;
}

export class InconsistentArchiveStateError extends Error {
  constructor(public basename: string, cause: unknown) {
    super(`archive 状态可能不一致（basename=${basename}），请检查文件系统`);
    this.name = "InconsistentArchiveStateError";
  }
}

export function validateBasename(basename: string): void {
  if (typeof basename !== "string" || basename.length === 0 || basename.length > 200) {
    throw new Error("basename 非法（类型或长度）");
  }
  if (
    basename.includes("/")
    || basename.includes("\\")
    || basename.includes("\0")
    || basename.includes("..")
  ) {
    throw new Error("basename 非法（含路径分隔符或 ..）");
  }
  if (!BASENAME_RE.test(basename)) {
    throw new Error("basename 非法（格式不匹配）");
  }
}

async function assertInArchiveDir(target: string): Promise<void> {
  const dirReal = await fs.realpath(path.resolve(config.archiveDir));
  let targetReal: string;
  try {
    targetReal = await fs.realpath(target);
  } catch {
    targetReal = path.resolve(target);
  }
  if (!targetReal.startsWith(dirReal + path.sep) && targetReal !== dirReal) {
    throw new Error("basename 越权（不在 archive 目录内）");
  }
}

function rewriteFrontmatter(text: string, op: "add" | "remove"): string {
  const match = text.match(/^---\n([\s\S]*?\n)---\n/);
  if (!match) {
    throw new Error("archive 文件格式异常（缺少首段 frontmatter）");
  }

  const [full, inside] = match;
  const lines = inside.split("\n");
  while (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }

  const target = "pinned_session: true";

  if (op === "add") {
    if (lines.includes(target)) {
      return text;
    }
    lines.push(target);
  } else {
    const before = lines.length;
    const filtered = lines.filter((line) => {
      if (line === target) {
        return false;
      }
      if (line.startsWith("pinned_session:") && line !== target) {
        log.warn("[archive] pinned_session 变体未处理:", line);
        return true;
      }
      return true;
    });
    if (filtered.length === before) {
      return text;
    }
    lines.length = 0;
    lines.push(...filtered);
  }

  const newInside = lines.join("\n") + "\n";
  const newHeader = `---\n${newInside}---\n`;
  return newHeader + text.slice(full.length);
}

export async function pin(basename: string): Promise<PinResult> {
  return await togglePin(basename, true);
}

export async function unpin(basename: string): Promise<PinResult> {
  return await togglePin(basename, false);
}

async function togglePin(basename: string, pinned: boolean): Promise<PinResult> {
  validateBasename(basename);
  const directory = path.resolve(config.archiveDir);
  const srcPath = path.join(directory, basename);
  await assertInArchiveDir(srcPath);

  const isPinned = basename.startsWith(PIN_PREFIX);
  if (isPinned === pinned) {
    return { basename, archivePath: srcPath, pinned };
  }

  try {
    await fs.access(srcPath);
  } catch {
    throw new Error("archive 文件不存在");
  }

  const targetBaseRaw = pinned
    ? `${PIN_PREFIX}${basename}`
    : basename.slice(PIN_PREFIX.length);
  const targetStem = targetBaseRaw.replace(/\.md$/, "");
  const finalTargetPath = await resolveFinalPath(directory, targetStem);
  const finalBasename = path.basename(finalTargetPath);

  const text = await fs.readFile(srcPath, "utf8");
  const newText = rewriteFrontmatter(text, pinned ? "add" : "remove");
  const tmpPath = `${srcPath}.${randomUUID()}.tmp`;
  await fs.writeFile(tmpPath, newText, "utf8");
  await fs.rename(tmpPath, srcPath);

  try {
    await fs.rename(srcPath, finalTargetPath);
  } catch (error) {
    try {
      const rollbackText = rewriteFrontmatter(newText, pinned ? "remove" : "add");
      const rollbackTmpPath = `${srcPath}.${randomUUID()}.tmp`;
      await fs.writeFile(rollbackTmpPath, rollbackText, "utf8");
      await fs.rename(rollbackTmpPath, srcPath);
    } catch (rollbackError) {
      log.error("[archive.pin] rename 失败且回滚失败:", rollbackError);
      throw new InconsistentArchiveStateError(basename, rollbackError);
    }
    throw error;
  }

  log.info("[archive.pin] toggled", { basename, pinned, final: finalBasename });

  return { basename: finalBasename, archivePath: finalTargetPath, pinned };
}
