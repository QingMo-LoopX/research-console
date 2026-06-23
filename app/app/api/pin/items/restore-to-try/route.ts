import "server-only";

import { ArchiveStubError, restoreToTry, validateItemId } from "@/lib/pin";
import { log } from "@/lib/log";
import { redact } from "@/lib/redact";

export const runtime = "nodejs";

type Body = { id?: unknown };

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "";
}

function pinDisabled() {
  return Response.json({ error: "Pin 功能已禁用（PIN_ENABLED=0）" }, { status: 503 });
}

function handleError(error: unknown) {
  log.error("[/api/pin/items/restore-to-try] failed", error);
  if (error instanceof ArchiveStubError) {
    return Response.json({ error: "Pin 文件可能是 iCloud 未下载的 stub，请到 Finder 双击下载" }, { status: 500 });
  }
  const message = redact(getErrorMessage(error) || "服务端异常");
  if (message.includes("item 不在已试归档")) {
    return Response.json({ error: message }, { status: 404 });
  }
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
    if (typeof body.id !== "string") throw new Error("id 非法（格式不匹配）");
    validateItemId(body.id);
    return Response.json(await restoreToTry(body.id));
  } catch (error) {
    return handleError(error);
  }
}
