import { ResearchConsoleView } from "@/components/ResearchConsoleView";

export default function ResearchPage() {
  return (
    <ResearchConsoleView
      title="主动调研"
      description="输入主题后按关键词搜索 GitHub / X，并保留翻译、存档和 Pin 工作流。"
      defaultQuery=""
      activePage="research"
    />
  );
}
