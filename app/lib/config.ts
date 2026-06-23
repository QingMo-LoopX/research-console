import "server-only";

import path from "node:path";

const archiveDirFromEnv = process.env.ARCHIVE_DIR?.trim();
const favoritesDirFromEnv = process.env.FAVORITES_DIR?.trim();
const DEFAULT_OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) {
    throw new Error(`[config] ${name} 未配置，请在 app/.env.local 填入`);
  }
  return v;
}

export const config = {
  get anthropicApiKey(): string {
    return requireEnv("ANTHROPIC_API_KEY");
  },
  get modelProvider(): "anthropic" | "openrouter" {
    const provider = process.env.MODEL_PROVIDER?.trim().toLowerCase();
    if (!provider || provider === "anthropic") {
      return "anthropic";
    }
    if (provider === "openrouter") {
      return "openrouter";
    }
    throw new Error(`[config] MODEL_PROVIDER 不支持: ${provider}`);
  },
  anthropicModel: process.env.ANTHROPIC_MODEL || "claude-sonnet-4-6",
  get openRouterApiKey(): string {
    return requireEnv("OPENROUTER_API_KEY");
  },
  openRouterModel: process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini",
  openRouterBaseUrl: (process.env.OPENROUTER_BASE_URL || DEFAULT_OPENROUTER_BASE_URL).replace(/\/+$/, ""),
  githubToken: process.env.GITHUB_TOKEN || null,
  productHuntToken: process.env.PRODUCT_HUNT_TOKEN || null,
  xaiApiKey: process.env.XAI_API_KEY || null,
  archiveDir: archiveDirFromEnv || path.resolve(process.cwd(), "../data/调研存档"),
  favoritesDir: favoritesDirFromEnv
    || (archiveDirFromEnv
      ? `${archiveDirFromEnv.replace(/\/调研存档\/?$/, "")}/收藏`
      : path.resolve(process.cwd(), "../data/收藏")),
};
