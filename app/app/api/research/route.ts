import "server-only";

import { log } from "@/lib/log";
import { runResearch } from "@/lib/orchestrator";
import { redact } from "@/lib/redact";
import type { ResearchMode } from "@/lib/shared/types";

export const runtime = "nodejs";
const MAX_LIMIT = 100;

function isAbortError(error: unknown): boolean {
  return (
    error instanceof DOMException && error.name === "AbortError"
  ) || (
    error instanceof Error && error.name === "AbortError"
  );
}

export async function POST(request: Request) {
  log.info("[route] signal type", request.signal?.constructor?.name);

  let body: { query?: string; limit?: unknown; mode?: unknown };
  try {
    body = await request.json();
  } catch (error) {
    log.warn("[route] invalid json body", error);
    return Response.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }

  const query = body.query?.trim();
  if (!query) {
    return Response.json({ error: "query 不能为空" }, { status: 400 });
  }

  const mode: ResearchMode = body.mode === "ai-growth" || body.mode === "daily-discovery" ? body.mode : "default";
  const limit = typeof body.limit === "number" && Number.isFinite(body.limit)
    ? Math.min(MAX_LIMIT, Math.max(1, Math.trunc(body.limit)))
    : undefined;

  try {
    const data = await runResearch(query, { signal: request.signal, limit, mode });
    return Response.json(data);
  } catch (error) {
    if (request.signal.aborted || isAbortError(error)) {
      log.warn("[route] request aborted", error);
      return Response.json({ error: "请求已取消" }, { status: 499 });
    }

    log.error("[route] runResearch failed", error);
    const message = error instanceof Error ? error.message : "服务端异常";
    return Response.json({ error: redact(message) }, { status: 500 });
  }
}
