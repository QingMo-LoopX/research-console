import type { Metadata } from "next";

import { Toaster } from "@/components/ui/sonner";

import "./globals.css";

export const metadata: Metadata = {
  title: "research-console",
  description: "本地调研工作台",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-bg text-ink-2 antialiased" style={{ fontFamily: "var(--font-sans)" }}>
        {children}
        <Toaster position="top-center" />
      </body>
    </html>
  );
}
