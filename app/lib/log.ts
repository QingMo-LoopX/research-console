import "server-only";

import { redact } from "./redact";

type ConsoleMethod = "log" | "warn" | "error";

function safe(args: unknown[]): unknown[] {
  return args.map((arg) => {
    if (typeof arg === "string") {
      return redact(arg);
    }

    if (arg instanceof Error) {
      // 故意 new 一个新 Error，丢弃原 stack。
      // trade-off：开发期无法从 stack 直接还原文件/行号，但能避免 stack 里潜在 token 外泄。
      return new Error(redact(arg.message));
    }

    try {
      return redact(JSON.stringify(arg));
    } catch {
      return "[Unserializable]";
    }
  });
}

function write(method: ConsoleMethod, args: unknown[]): void {
  const sink = globalThis.console[method] as (...values: unknown[]) => void;
  sink(...safe(args));
}

export const log = {
  info: (...args: unknown[]) => write("log", args),
  warn: (...args: unknown[]) => write("warn", args),
  error: (...args: unknown[]) => write("error", args),
};
