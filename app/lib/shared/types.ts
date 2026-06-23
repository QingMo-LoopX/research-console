export type Platform =
  | "github"
  | "huggingface"
  | "producthunt"
  | "hackernews"
  | "x"
  | "xiaohongshu";
export type ResultLayer = "direct" | "workflow" | "adjacent" | "other";
export type ResearchMode = "default" | "ai-growth" | "daily-discovery";

export interface ResultMetric {
  label: string;
  value: number;
  icon?: string;
}

export interface ResultInsight {
  signal: string;
  reason: string;
  verdict: string;
}

export interface Result {
  id: string;
  platform: Platform;
  layer?: ResultLayer;
  title: string;
  subtitle?: string;
  url: string;
  discussionUrl?: string;
  summary: string;
  summary_zh?: string;
  insight?: ResultInsight;
  tags: string[];
  timestamp?: string;
  metrics: ResultMetric[];
  raw: unknown;
}

export interface SearchOptions {
  limit?: number;
  mode?: ResearchMode;
  signal?: AbortSignal;
}

export interface Source {
  name: Platform;
  displayName: string;
  isDisabled?: boolean;
  search(keywords: string[], opts?: SearchOptions): Promise<Result[]>;
}

export interface ResearchResponse {
  query: string;
  translations: Record<Platform, string[]>;
  results: Result[];
  perSourceCount: Record<Platform, number>;
  sourceErrors: Record<Platform, string>;
  sourceDisabled: Platform[];
  elapsedMs: number;
  archivePath: string | null;
}

export interface ArchiveInput {
  query: string;
  translations: Record<Platform, string[]>;
  results: Result[];
  sources: Platform[];
  archive_type?: "research" | "favorites";
}
