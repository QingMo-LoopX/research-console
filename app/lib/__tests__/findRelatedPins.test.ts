import { describe, it, expect } from "vitest";

import { findRelatedPins } from "@/lib/shared/findRelatedPins";
import type { Platform } from "@/lib/shared/types";
import type { PinnedItem } from "@/components/hooks/usePinnedItems";

function makeItem(overrides: Partial<PinnedItem> & Pick<PinnedItem, "id">): PinnedItem {
  return {
    platform: "github",
    title: "",
    url: "https://example.com",
    summary: "",
    tags: [],
    source_query: "",
    source_date: "2026-04-23",
    ...overrides,
  };
}

function makeTranslations(partial: Partial<Record<Platform, string[]>>): Record<Platform, string[]> {
  return {
    github: partial.github ?? [],
    huggingface: partial.huggingface ?? [],
    producthunt: partial.producthunt ?? [],
    hackernews: partial.hackernews ?? [],
    x: partial.x ?? [],
    xiaohongshu: partial.xiaohongshu ?? [],
  };
}

describe("findRelatedPins", () => {
  it("case 1 happy: query 与 pin 的 tags + source_query 有 ≥2 重叠，返回相关", () => {
    const pinned = [
      makeItem({
        id: "github:microsoft/qlib",
        title: "microsoft/qlib",
        tags: ["quant", "Python"],
        source_query: "量化框架",
      }),
    ];
    const tried: PinnedItem[] = [];
    const related = findRelatedPins(
      "AI 量化投资",
      makeTranslations({ github: ["quant", "trading"] }),
      pinned,
      tried,
    );
    expect(related).toHaveLength(1);
    expect(related[0].pin.id).toBe("github:microsoft/qlib");
    expect(related[0].overlap).toBeGreaterThanOrEqual(2);
    expect(related[0].fromTried).toBe(false);
  });

  it("case 2 overlap<2 过滤：只命中 1 个 token 的 pin 不返回", () => {
    const pinned = [
      makeItem({
        id: "github:x/y",
        title: "doc tool",
        tags: ["docs"],
        source_query: "写作",
      }),
    ];
    const related = findRelatedPins(
      "PRD 写",
      makeTranslations({ github: ["prd"] }),
      pinned,
      [],
    );
    // 只有"写"一个 token 可能重叠；overlap <2 → 过滤
    expect(related).toEqual([]);
  });

  it("case 3 停用词排除：仅通用词『工具』命中不算相关", () => {
    const pinned = [
      makeItem({
        id: "github:a/b",
        title: "PRD tools",
        tags: ["fintech"],
        source_query: "PRD 写作工具",
      }),
    ];
    const related = findRelatedPins(
      "量化投资工具",
      makeTranslations({}),
      pinned,
      [],
    );
    // "工具" 被 STOPWORDS_ZH 过滤；其它无重叠 → 空
    expect(related).toEqual([]);
  });

  it("case 4 空 pinned + 空 tried 直接返回空数组", () => {
    const related = findRelatedPins(
      "任何查询",
      makeTranslations({ github: ["anything"] }),
      [],
      [],
    );
    expect(related).toEqual([]);
  });
});
