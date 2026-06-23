import type { PinnedItem } from "@/components/hooks/usePinnedItems"
import type { Platform } from "@/lib/shared/types"

export type DrawerTab = "pinned" | "tried"
export type PinExportFilter = {
  status?: "to-try" | "tried"
  query?: string
  tags?: string[]
}

export const EMPTY_MESSAGES: Record<DrawerTab, string> = {
  pinned: "还没 Pin 过任何内容；在搜索结果里点图钉加进来",
  tried: "还没标记过任何\"已试\"；试过的项目点「🏆 标已试」会归档到这里",
}

export const PLATFORM_LABELS: Record<Platform, string> = {
  github: "GitHub",
  huggingface: "Hugging Face",
  producthunt: "Product Hunt",
  hackernews: "Hacker News",
  x: "X",
  xiaohongshu: "小红书",
}

export const PLATFORM_BADGE_CLASSES: Record<Platform, string> = {
  github: "bg-platform-github text-accent-ink",
  huggingface: "bg-accent text-accent-ink",
  producthunt: "bg-accent text-accent-ink",
  hackernews: "bg-platform-x text-accent-ink",
  x: "bg-platform-x text-accent-ink",
  xiaohongshu: "bg-accent text-accent-ink",
}

export function filterItems(items: PinnedItem[], query: string, activeTags: string[]): PinnedItem[] {
  const needle = query.trim().toLowerCase()
  return items.filter((item) => {
    if (needle) {
      const haystack = [item.title, item.summary, item.summary_zh ?? ""].join(" ").toLowerCase()
      if (!haystack.includes(needle)) return false
    }
    if (activeTags.length === 0) return true
    const tags = new Set(item.tags)
    return activeTags.every((tag) => tags.has(tag))
  })
}

export function getTagGroups(items: PinnedItem[]): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>()
  for (const item of items) {
    for (const tag of item.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((left, right) => right.count - left.count || left.tag.localeCompare(right.tag, "zh-CN"))
}

export function sourceQueryLabel(sourceQuery: string): string {
  return sourceQuery || "(未知，迁移项)"
}
