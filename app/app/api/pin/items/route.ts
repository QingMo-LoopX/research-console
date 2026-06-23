import "server-only";

import {
  ArchiveStubError,
  addPinned,
  readAll,
  removeItem,
  validateItem,
  validateItemId,
} from "@/lib/pin";
import { log } from "@/lib/log";
import { redact } from "@/lib/redact";

export const runtime = "nodejs";

type ItemsBody = {
  item?: unknown;
  id?: unknown;
  from?: unknown;
};

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "";
}

function pinDisabled() {
  return Response.json({ error: "Pin 功能已禁用（PIN_ENABLED=0）" }, { status: 503 });
}

async function readBody(request: Request): Promise<ItemsBody> {
  const parsed = await request.json() as unknown;
  return typeof parsed === "object" && parsed !== null ? parsed as ItemsBody : {};
}

function handleError(scope: string, error: unknown) {
  log.error(scope, error);
  if (error instanceof ArchiveStubError) {
    return Response.json({ error: "Pin 文件可能是 iCloud 未下载的 stub，请到 Finder 双击下载" }, { status: 500 });
  }
  const message = redact(getErrorMessage(error) || "服务端异常");
  if (message.includes("item 不在待试清单") || message.includes("item 不在已试归档")) {
    return Response.json({ error: message }, { status: 404 });
  }
  if (message.includes("非法")) {
    return Response.json({ error: message }, { status: 400 });
  }
  return Response.json({ error: message }, { status: 500 });
}

export async function GET() {
  if (process.env.PIN_ENABLED === "0") return pinDisabled();
  try {
    return Response.json(await readAll());
  } catch (error) {
    return handleError("[/api/pin/items][GET] failed", error);
  }
}

export async function POST(request: Request) {
  if (process.env.PIN_ENABLED === "0") return pinDisabled();
  let body: ItemsBody;
  try {
    body = await readBody(request);
  } catch {
    return Response.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }
  try {
    return Response.json(await addPinned(validateItem(body.item)));
  } catch (error) {
    return handleError("[/api/pin/items][POST] failed", error);
  }
}

export async function DELETE(request: Request) {
  if (process.env.PIN_ENABLED === "0") return pinDisabled();
  let body: ItemsBody;
  try {
    body = await readBody(request);
  } catch {
    return Response.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }
  try {
    if (typeof body.id !== "string") throw new Error("id 非法（格式不匹配）");
    if (body.from !== "pinned" && body.from !== "tried") throw new Error("from 非法");
    validateItemId(body.id);
    return Response.json(await removeItem(body.id, body.from));
  } catch (error) {
    return handleError("[/api/pin/items][DELETE] failed", error);
  }
}
