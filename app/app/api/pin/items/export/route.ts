import "server-only";

import { ArchiveStubError, exportToMarkdown } from "@/lib/pin";
import { log } from "@/lib/log";
import { redact } from "@/lib/redact";

export const runtime = "nodejs";

type Body = {
  status?: unknown;
  query?: unknown;
  tags?: unknown;
};

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "";
}

function pinDisabled() {
  return Response.json({ error: "Pin 功能已禁用（PIN_ENABLED=0）" }, { status: 503 });
}

function handleError(error: unknown) {
  log.error("[/api/pin/items/export] failed", error);
  if (error instanceof ArchiveStubError) {
    return Response.json({ error: "Pin 文件可能是 iCloud 未下载的 stub，请到 Finder 双击下载" }, { status: 500 });
  }
  const message = redact(getErrorMessage(error) || "服务端异常");
  if (message.includes("非法")) {
    return Response.json({ error: message }, { status: 400 });
  }
  return Response.json({ error: message }, { status: 500 });
}

export async function POST(request: Request) {
  if (process.env.PIN_ENABLED === "0") return pinDisabled();
  let body: Body;
  try {
    const parsed = await request.json() as unknown;
    body = typeof parsed === "object" && parsed !== null ? parsed as Body : {};
  } catch {
    return Response.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }
  try {
    if (body.status !== undefined && body.status !== "to-try" && body.status !== "tried") {
      throw new Error("status 非法");
    }
    if (body.query !== undefined && typeof body.query !== "string") {
      throw new Error("query 非法");
    }
    if (body.tags !== undefined && (!Array.isArray(body.tags) || body.tags.some((tag) => typeof tag !== "string"))) {
      throw new Error("tags 非法");
    }
    return Response.json({
      path: await exportToMarkdown({
        status: body.status,
        query: body.query,
        tags: body.tags,
      }),
    });
  } catch (error) {
    return handleError(error);
  }
}
