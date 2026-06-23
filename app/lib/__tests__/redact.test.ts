import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { redact } = await import("../redact");

describe("redact", () => {
  it("masks sk-* tokens", () => {
    const token = ["sk", "abcdefghij1234567890XYZxyz"].join("-");
    const out = redact(`key=${token}`);
    expect(out).not.toContain(token.slice(0, 13));
    expect(out).toContain("[REDACTED]");
  });

  it("masks xai-* tokens", () => {
    const token = ["xai", "abcdefghij1234567890XYZxyz"].join("-");
    const out = redact(`key=${token}`);
    expect(out).not.toContain(token.slice(0, 14));
    expect(out).toContain("[REDACTED]");
  });

  it("masks GitHub tokens with 36+ chars", () => {
    const token = ["ghp", "_", "a".repeat(36)].join("");
    const out = redact(token);
    expect(out).toContain("[REDACTED]");
    expect(out).not.toContain("aaaa");
  });

  it("masks bearer auth headers", () => {
    const out = redact(["Authorization:", "Bearer", "xyz123abc"].join(" "));
    expect(out).toMatch(/Bearer \[REDACTED\]/);
  });

  it("masks JWT-like values", () => {
    const out = redact("token=eyJabcdef.eyJghijkl.signature_aaaa");
    expect(out).toContain("[REDACTED]");
  });

  it("masks URL token query value but keeps key", () => {
    const out = redact("https://api.x.ai/?token=abcdef123456789");
    expect(out).toContain("?token=[REDACTED]");
    expect(out).toContain("https://api.x.ai/");
  });

  it("masks long base64-like blobs (60+ chars)", () => {
    const blob = "a".repeat(60);
    const out = redact(`payload=${blob}`);
    expect(out).toContain("[REDACTED]");
  });
});
