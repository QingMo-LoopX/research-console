import "server-only";

const PATTERNS: Array<{ name: string; re: RegExp; replace: string }> = [
  {
    name: "sk",
    re: /sk-[A-Za-z0-9_-]{20,}/g,
    replace: "[REDACTED]",
  },
  {
    name: "xai",
    re: /xai-[A-Za-z0-9_-]{20,}/g,
    replace: "[REDACTED]",
  },
  {
    name: "ghX",
    re: /gh[pousr]_[A-Za-z0-9]{36,}/g,
    replace: "[REDACTED]",
  },
  {
    name: "bearer",
    re: /Bearer\s+\S+/gi,
    replace: "Bearer [REDACTED]",
  },
  {
    name: "jwt",
    re: /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
    replace: "[REDACTED]",
  },
  {
    name: "url-t",
    re: /([?&](?:token|api_key|key|access_token)=)[^&\s]+/gi,
    replace: "$1[REDACTED]",
  },
  {
    name: "b64",
    re: /[A-Za-z0-9+/=_-]{60,}/g,
    replace: "[REDACTED]",
  },
];

export function redact(input: string): string {
  return PATTERNS.reduce(
    (output, pattern) => output.replace(pattern.re, pattern.replace),
    input,
  );
}
