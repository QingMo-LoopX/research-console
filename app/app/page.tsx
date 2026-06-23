import { ResearchConsoleView } from "@/components/ResearchConsoleView";

export default function Page() {
  return (
    <ResearchConsoleView
      title="每日发现"
      description="无关键词，汇总 GitHub、Hugging Face、Product Hunt 和 Hacker News 的今日热度异动。"
      defaultQuery="今日星标异动榜"
      defaultMode="daily-discovery"
      defaultLimit={25}
      activePage="discovery"
      autoRun
      showSearchForm={false}
    />
  );
}
