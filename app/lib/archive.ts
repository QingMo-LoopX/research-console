import "server-only";

import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

import { config } from "@/lib/config";
import type { ArchiveInput, Platform, Result, ResultLayer } from "@/lib/shared/types";

function formatDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function slugify(query: string): string {
  const slug = query
    .replace(/[^\w\u4e00-\u9fa5]+/g, "-")
    .slice(0, 40)
    .replace(/^-|-$/g, "");

  return slug || "research";
}

function yamlQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function yamlStringList(items: string[]): string {
  return `[${items.map(yamlQuote).join(", ")}]`;
}

function yamlPlatformList(items: Platform[]): string {
  return `[${items.join(", ")}]`;
}

function formatMetric(result: Result, label: string): string | null {
  const metric = result.metrics.find((item) => item.label === label);
  if (!metric) {
    return null;
  }

  if (label === "stars") {
    return `⭐${metric.value}`;
  }
  if (label === "forks") {
    return `🍴${metric.value}`;
  }
  if (label === "likes") {
    return `❤️${metric.value}`;
  }
  if (label === "retweets") {
    return `🔁${metric.value}`;
  }
  if (label === "downloads") {
    return `downloads:${metric.value}`;
  }
  if (label === "points") {
    return `points:${metric.value}`;
  }
  if (label === "comments") {
    return `comments:${metric.value}`;
  }
  if (label === "votes") {
    return `votes:${metric.value}`;
  }

  return `${metric.label}:${metric.value}`;
}

function renderResult(result: Result): string {
  const summary = result.summary.replace(/\s+/g, " ").trim();
  const metrics = ["stars today", "stars", "forks", "downloads", "likes", "votes", "points", "comments", "retweets"]
    .map((label) => formatMetric(result, label))
    .filter(Boolean)
    .join(" ");
  const lines = [`- [${result.title}](${result.url})${metrics ? ` ${metrics}` : ""} · ${summary}`];

  if (result.summary_zh && result.summary_zh.trim().length > 0) {
    lines.push(`  - 中文摘要：${result.summary_zh}`);
  }

  lines.push(`  - tags: ${result.tags.join(", ") || "-"}`);

  if (result.platform === "github" && result.timestamp) {
    lines.push(`  - pushed_at: ${result.timestamp}`);
  } else if (result.platform === "x" && result.timestamp) {
    lines.push(`  - posted_at: ${result.timestamp}`);
  } else if (result.timestamp) {
    lines.push(`  - timestamp: ${result.timestamp}`);
  }

  if (result.platform === "x" && result.subtitle) {
    lines.push(`  - author: ${result.subtitle}`);
  }

  return lines.join("\n");
}

const LAYER_ORDER: ResultLayer[] = ["direct", "workflow", "adjacent", "other"];

function layerHeading(layer: ResultLayer): string {
  if (layer === "direct") {
    return "直接 PRD 工具";
  }
  if (layer === "workflow") {
    return "工作流 / 模板 / Agent";
  }
  if (layer === "adjacent") {
    return "邻近文档 / 需求方法";
  }
  return "其他相关";
}

function headingFor(platform: Platform): string {
  if (platform === "github") {
    return "GitHub";
  }
  if (platform === "huggingface") {
    return "Hugging Face";
  }
  if (platform === "producthunt") {
    return "Product Hunt";
  }
  if (platform === "hackernews") {
    return "Hacker News";
  }
  if (platform === "x") {
    return "X";
  }
  if (platform === "xiaohongshu") {
    return "Xiaohongshu";
  }
  return platform;
}

function renderMarkdown(input: ArchiveInput, date: string): string {
  const sections = input.sources.map((platform) => {
    const results = input.results.filter((result) => result.platform === platform);
    const groups = LAYER_ORDER
      .map((layer) => ({
        layer,
        results: results.filter((result) => (result.layer ?? "other") === layer),
      }))
      .filter((group) => group.results.length > 0);
    const body = groups.length > 0
      ? groups.map((group) => `### ${layerHeading(group.layer)}\n\n${group.results.map(renderResult).join("\n")}`).join("\n\n")
      : "- 无结果";
    return `## ${headingFor(platform)}\n\n${body}`;
  });

  const frontmatter = [
    "---",
    `query: ${yamlQuote(input.query)}`,
    `date: ${date}`,
    `sources: ${yamlPlatformList(input.sources)}`,
    `keyword_translations_github: ${yamlStringList(input.translations.github)}`,
    `keyword_translations_x: ${yamlStringList(input.translations.x)}`,
    `result_count: ${input.results.length}`,
    `archive_type: ${input.archive_type ?? "research"}`,
    "---",
    "",
  ];

  return [...frontmatter, ...sections].join("\n");
}

export async function resolveFinalPath(directory: string, basename: string): Promise<string> {
  let attempt = 0;

  while (true) {
    const suffix = attempt === 0 ? "" : `-${attempt + 1}`;
    const filePath = path.resolve(directory, `${basename}${suffix}.md`);

    try {
      await fs.access(filePath);
      attempt += 1;
    } catch {
      return filePath;
    }
  }
}

export async function save(input: ArchiveInput): Promise<string> {
  const now = new Date();
  const date = formatDate(now);
  const directory = path.resolve(config.archiveDir);
  const basename = `${date}-${slugify(input.query)}`;
  const finalPath = await resolveFinalPath(directory, basename);
  const tmpPath = `${finalPath}.${randomUUID()}.tmp`;
  const markdown = renderMarkdown(input, date);

  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(tmpPath, markdown, "utf8");
  await fs.rename(tmpPath, finalPath);

  return finalPath;
}
