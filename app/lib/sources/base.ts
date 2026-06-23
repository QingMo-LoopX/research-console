import "server-only";

import type { Platform } from "@/lib/shared/types";

export class SourceError extends Error {
  constructor(
    public platform: Platform,
    message: string,
  ) {
    super(message);
    this.name = "SourceError";
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}
