// 被动检索匹配算法（PRD v1.7 §5.8 / spec v1.7.1 §5.1）
// 纯函数，跨端；不加 "server-only"。
// 由客户端 PinRelatedHint 组件消费。

import type { Platform } from "@/lib/shared/types";
import type { PinnedItem } from "@/components/hooks/usePinnedItems";

const STOPWORDS_ZH = new Set([
  "工具", "框架", "平台", "项目", "方法", "方案", "系统", "应用", "研究", "开源",
  "的", "了", "是", "在", "有", "和", "与", "或", "及", "等",
]);

export interface RelatedPin {
  pin: PinnedItem;
  overlap: number;
  fromTried: boolean;
}

/**
 * 把一段文本拆成 token 集合。
 * - 英文：lowercase + 空格/标点分词 + 去 ≤1 字符
 * - 中文：**仅**按 2 字 bigram（放弃单字 fallback，避免通用单字绕过停用词）；bigram 过滤 STOPWORDS_ZH
 *
 * 注：spec §5.8 原版保留中文单字，实测 `量化投资工具` vs `PRD 写作工具` 会因单字「工」「具」命中造成
 * 误匹配。本实现改为只取 bigram——中文语义最小单元本来就是双字词，单字 token 噪声远大于信号。
 */
export function tokenize(text: string): Set<string> {
  const tokens = new Set<string>();
  if (!text) return tokens;

  // 英文分词
  text
    .toLowerCase()
    .replace(/["']/g, "")
    .split(/[\s,\/.\-_]+/)
    .forEach((w) => {
      if (w.length >= 2) tokens.add(w);
    });

  // 中文 bigram
  const zhChars: string[] = [];
  for (const char of text) {
    if (/[\u4e00-\u9fa5]/.test(char)) zhChars.push(char);
  }
  for (let i = 0; i + 1 < zhChars.length; i++) {
    const bigram = zhChars[i] + zhChars[i + 1];
    if (!STOPWORDS_ZH.has(bigram)) tokens.add(bigram);
  }
  return tokens;
}

/**
 * 找出与当前搜索相关的已 Pin 项。
 * - overlap >= 2 才算相关
 * - 排序：overlap desc → fromTried 待试前（false < true）→ source_date desc
 * - 取前 5 条
 */
export function findRelatedPins(
  query: string,
  translations: Record<Platform, string[]>,
  pinned: PinnedItem[],
  tried: PinnedItem[],
): RelatedPin[] {
  // 1. 构造当前搜索 token 集
  const currentTokens = new Set<string>();
  const githubKw = translations.github ?? [];
  const xKw = translations.x ?? [];
  for (const kw of [...githubKw, ...xKw]) {
    tokenize(kw).forEach((t) => currentTokens.add(t));
  }
  tokenize(query).forEach((t) => currentTokens.add(t));

  if (currentTokens.size === 0) return [];

  // 2. 合并两源，计算 overlap
  const all = [
    ...pinned.map((pin) => ({ pin, fromTried: false })),
    ...tried.map((pin) => ({ pin, fromTried: true })),
  ];

  const scored: RelatedPin[] = all.map(({ pin, fromTried }) => {
    const pinTokens = new Set<string>();
    const sources = [pin.title, ...pin.tags, pin.source_query];
    for (const s of sources) {
      tokenize(s).forEach((t) => pinTokens.add(t));
    }
    let overlap = 0;
    for (const t of currentTokens) {
      if (pinTokens.has(t)) overlap++;
    }
    return { pin, overlap, fromTried };
  });

  // 3. overlap >= 2 过滤 + 排序 + 取前 5
  return scored
    .filter((s) => s.overlap >= 2)
    .sort(
      (a, b) =>
        b.overlap - a.overlap ||
        Number(a.fromTried) - Number(b.fromTried) ||
        new Date(b.pin.source_date).getTime() - new Date(a.pin.source_date).getTime(),
    )
    .slice(0, 5);
}
