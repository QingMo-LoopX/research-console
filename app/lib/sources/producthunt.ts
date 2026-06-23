import "server-only";

import { config } from "@/lib/config";
import { isAbortError, SourceError } from "@/lib/sources/base";
import type { Result, SearchOptions, Source } from "@/lib/shared/types";

type ProductHuntPost = {
  id?: string;
  name?: string;
  tagline?: string;
  url?: string;
  website?: string;
  votesCount?: number;
  commentsCount?: number;
  featuredAt?: string;
  topics?: {
    edges?: Array<{
      node?: {
        name?: string;
      };
    }>;
  };
};

type ProductHuntResponse = {
  data?: {
    posts?: {
      edges?: Array<{
        node?: ProductHuntPost;
      }>;
    };
  };
  errors?: Array<{ message?: string }>;
};

const API_URL = "https://api.producthunt.com/v2/api/graphql";
const POSTS_QUERY = `
  query DailyDiscoveryPosts($first: Int!, $postedAfter: DateTime!, $postedBefore: DateTime!) {
    posts(first: $first, order: VOTES, postedAfter: $postedAfter, postedBefore: $postedBefore) {
      edges {
        node {
          id
          name
          tagline
          url
          website
          votesCount
          commentsCount
          featuredAt
          topics {
            edges {
              node {
                name
              }
            }
          }
        }
      }
    }
  }
`;

function withTimeout(signal?: AbortSignal): AbortSignal {
  return signal
    ? AbortSignal.any([signal, AbortSignal.timeout(30_000)])
    : AbortSignal.timeout(30_000);
}

function normalizeNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function todayRange(): { postedAfter: string; postedBefore: string } {
  const now = new Date();
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return {
    postedAfter: start.toISOString(),
    postedBefore: end.toISOString(),
  };
}

function buildInsight(input: { votes: number; comments: number; tagline: string }): Result["insight"] {
  return {
    signal: `${input.votes.toLocaleString("en-US")} votes · ${input.comments.toLocaleString("en-US")} comments`,
    reason: input.tagline || "今日在 Product Hunt 获得产品发布热度，适合判断新产品定位和早期需求。",
    verdict: input.votes >= 500 || input.comments >= 80
      ? "优先点开"
      : input.votes >= 100 || input.comments >= 20
        ? "值得扫一眼"
        : "可快速判断",
  };
}

function toResult(post: ProductHuntPost): Result | null {
  if (!post.id || !post.name) {
    return null;
  }

  const votes = normalizeNumber(post.votesCount);
  const comments = normalizeNumber(post.commentsCount);
  const tagline = post.tagline?.trim() ?? "";
  const topics = post.topics?.edges
    ?.map((edge) => edge.node?.name?.trim())
    .filter((name): name is string => Boolean(name)) ?? [];

  return {
    id: `producthunt:${post.id}`,
    platform: "producthunt",
    title: post.name,
    url: post.website || post.url || "https://www.producthunt.com/",
    summary: tagline || "Product Hunt launch",
    insight: buildInsight({ votes, comments, tagline }),
    tags: [...new Set(topics)].slice(0, 5),
    timestamp: post.featuredAt,
    metrics: [
      { label: "votes", value: votes, icon: "star" },
      { label: "comments", value: comments, icon: "message" },
    ],
    raw: post,
  };
}

export class ProductHuntSource implements Source {
  name = "producthunt" as const;
  displayName = "Product Hunt";
  isDisabled = !config.productHuntToken;

  async search(_keywords: string[], opts: SearchOptions = {}): Promise<Result[]> {
    if (opts.mode !== "daily-discovery") {
      return [];
    }
    if (!config.productHuntToken) {
      throw new SourceError("producthunt", "Product Hunt 未配置 PRODUCT_HUNT_TOKEN");
    }

    const limit = typeof opts.limit === "number" ? opts.limit : 25;
    const variables = {
      first: Math.min(50, Math.max(1, limit)),
      ...todayRange(),
    };

    let response: Response;
    try {
      response = await fetch(API_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.productHuntToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": "research-console/1.0",
        },
        body: JSON.stringify({ query: POSTS_QUERY, variables }),
        signal: withTimeout(opts.signal),
      });
    } catch (error) {
      if (isAbortError(error)) {
        throw error;
      }
      const message = error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200);
      throw new SourceError("producthunt", `Product Hunt 请求失败: ${message}`);
    }

    if (!response.ok) {
      throw new SourceError("producthunt", `Product Hunt 请求失败: HTTP ${response.status}`);
    }

    let payload: ProductHuntResponse;
    try {
      payload = (await response.json()) as ProductHuntResponse;
    } catch {
      throw new SourceError("producthunt", "Product Hunt 返回格式异常");
    }

    if (payload.errors?.length) {
      throw new SourceError("producthunt", `Product Hunt GraphQL 错误: ${payload.errors[0]?.message ?? "unknown"}`);
    }

    const edges = payload.data?.posts?.edges;
    if (!Array.isArray(edges)) {
      throw new SourceError("producthunt", "Product Hunt 返回格式异常");
    }

    const results = edges
      .map((edge) => edge.node ? toResult(edge.node) : null)
      .filter((result): result is Result => Boolean(result))
      .sort((left, right) => (right.metrics[0]?.value ?? 0) - (left.metrics[0]?.value ?? 0))
      .slice(0, limit);

    if (results.length === 0) {
      throw new SourceError("producthunt", "Product Hunt 今日暂无可解析结果");
    }

    return results;
  }
}
