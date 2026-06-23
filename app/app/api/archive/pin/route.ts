import "server-only";

import {
  InconsistentArchiveStateError,
  pin,
  unpin,
  validateBasename,
} from "@/lib/archive.pin";
import { log } from "@/lib/log";
import { redact } from "@/lib/redact";

export const runtime = "nodejs";

type PinRequestBody = {
  basename?: unknown;
  pinned?: unknown;
};

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === "string" ? error : "";
}

export async function POST(request: Request) {
  if (process.env.PIN_ENABLED === "0") {
    return Response.json({ error: "Pin 功能已禁用（PIN_ENABLED=0）" }, { status: 503 });
  }

  let body: PinRequestBody;
  try {
    const parsed = await request.json() as unknown;
    body = typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return Response.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }

  const { basename, pinned } = body;
  if (typeof basename !== "string" || typeof pinned !== "boolean") {
    return Response.json({ error: "basename 和 pinned 必填" }, { status: 400 });
  }

  try {
    validateBasename(basename);
  } catch (error) {
    return Response.json({ error: redact(getErrorMessage(error) || "basename 非法") }, { status: 400 });
  }

  try {
    const result = pinned ? await pin(basename) : await unpin(basename);
    return Response.json(result);
  } catch (error) {
    const message = getErrorMessage(error);
    log.error("[/api/archive/pin] failed:", error);

    if (error instanceof InconsistentArchiveStateError) {
      return Response.json({ error: redact(message) }, { status: 500 });
    }
    if (message.includes("不存在")) {
      return Response.json({ error: redact(message) }, { status: 404 });
    }
    if (message.includes("越权") || message.includes("非法") || message.includes("格式异常")) {
      return Response.json({ error: redact(message) }, { status: 400 });
    }

    return Response.json({ error: redact(message || "服务端异常") }, { status: 500 });
  }
}
