import type { Metadata } from "next";
import "./globals.css";
import "./components/rd/tokens.css";
import "./components/rd/rd.css";
import "./components/shell/shell.css";
import { ToastHost } from "./components/kit/toast-host";
import { ConfirmDialog } from "./components/kit/confirm-dialog";
import { TooltipLayer } from "./components/kit/tooltip-layer";
import { ConsoleShell } from "./components/shell/console-shell";
import { ThemeScript } from "./components/rd/theme-switch";
import { LEGACY_HISTORY_SCRIPT } from "@/lib/nav/legacy-history";

export const metadata: Metadata = {
  title: "UVEL 运营控制台",
  description: "UVEL 运营控制台",
  icons: { icon: "/uvel-mark-dark.png" },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="zh"
      className="h-full antialiased"
      data-theme="dark"
      suppressHydrationWarning
    >
      <head>
        <ThemeScript />
        <script dangerouslySetInnerHTML={{ __html: LEGACY_HISTORY_SCRIPT }} />
      </head>
      <body className="min-h-full">
        {/* 外壳挂在根布局，切页时侧栏、顶栏和页面标签栏不重挂。 */}
        <ConsoleShell>{children}</ConsoleShell>
        <TooltipLayer />
        <ToastHost />
        <ConfirmDialog />
      </body>
    </html>
  );
}
