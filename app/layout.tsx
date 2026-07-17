import type { Metadata } from "next";
import "./globals.css";

const MODULE_RECOVERY_SCRIPT = `
(() => {
  const recoveryKey = "tracepilot:module-recovery";
  const retryWindow = 30000;

  const showStaticRecovery = (message) => {
    const mount = () => {
      if (document.getElementById("tracepilot-module-recovery")) return;
      const panel = document.createElement("section");
      panel.id = "tracepilot-module-recovery";
      panel.setAttribute("role", "alert");
      panel.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:24px;background:#070707;color:#eee;font-family:Inter,'Noto Sans SC','Microsoft YaHei',sans-serif";

      const content = document.createElement("div");
      content.style.cssText = "width:min(620px,100%);padding:32px;border:1px solid #3a3a3a;background:#101010";
      const code = document.createElement("span");
      code.textContent = "MODULE / RECOVERY";
      code.style.cssText = "color:#888;font:600 11px/1.4 monospace;letter-spacing:.14em";
      const title = document.createElement("h1");
      title.textContent = "页面模块未能恢复";
      title.style.cssText = "margin:14px 0 10px;font-size:34px;font-weight:500;line-height:1.15";
      const copy = document.createElement("p");
      copy.textContent = "页面资源可能仍在更新，或浏览器保留了失败的模块记录。请重新加载；若当前会话仍可用，项目草稿会继续保留。";
      copy.style.cssText = "margin:0;color:#aaa;font-size:14px;line-height:1.75";
      const actions = document.createElement("div");
      actions.style.cssText = "margin-top:24px;display:flex;flex-wrap:wrap;gap:10px";
      const reload = document.createElement("button");
      reload.type = "button";
      reload.textContent = "重新加载页面";
      reload.style.cssText = "min-height:42px;padding:0 18px;border:1px solid #aaa;background:#e5e5e5;color:#111;cursor:pointer";
      reload.addEventListener("click", () => window.location.reload());
      const back = document.createElement("a");
      back.href = "/projects/new?step=import";
      back.textContent = "返回导入入口";
      back.style.cssText = "min-height:40px;padding:0 18px;display:inline-flex;align-items:center;border:1px solid #555;color:#ddd;text-decoration:none";
      const detail = document.createElement("code");
      detail.textContent = message || "Failed to load a dynamic module";
      detail.style.cssText = "margin-top:22px;display:block;color:#777;font-size:11px;overflow-wrap:anywhere";

      actions.append(reload, back);
      content.append(code, title, copy, actions, detail);
      panel.append(content);
      (document.body || document.documentElement).append(panel);
    };
    if (document.body) mount();
    else document.addEventListener("DOMContentLoaded", mount, { once: true });
  };

  window.addEventListener("vite:preloadError", (event) => {
    event.preventDefault();
    const currentUrl = window.location.pathname + window.location.search;
    const now = Date.now();
    let previousAttempt = null;
    try {
      const stored = window.sessionStorage.getItem(recoveryKey);
      previousAttempt = stored ? JSON.parse(stored) : null;
    } catch {
      showStaticRecovery(event.payload && event.payload.message);
      return;
    }
    if (
      previousAttempt
      && previousAttempt.url === currentUrl
      && now - previousAttempt.at < retryWindow
    ) {
      showStaticRecovery(event.payload && event.payload.message);
      return;
    }
    try {
      window.sessionStorage.setItem(recoveryKey, JSON.stringify({ url: currentUrl, at: now }));
    } catch {
      showStaticRecovery(event.payload && event.payload.message);
      return;
    }
    window.setTimeout(() => window.location.reload(), 1800);
  });
  window.addEventListener("load", () => {
    window.setTimeout(() => {
      try {
        window.sessionStorage.removeItem(recoveryKey);
      } catch {}
    }, 10000);
  }, { once: true });
})();
`;

const description = "输入对话记录，把决定、失败、证据与未闭环重新连成可回溯的项目星图。";

export const metadata: Metadata = {
  title: {
    default: "Tracefold · 项目决策与证据工作台",
    template: "%s · Tracefold",
  },
  description,
  icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
  openGraph: {
    title: "Tracefold · 项目决策与证据工作台",
    description,
    type: "website",
    locale: "zh_CN",
  },
  twitter: {
    card: "summary",
    title: "Tracefold · 项目决策与证据工作台",
    description,
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <head>
        <script dangerouslySetInnerHTML={{ __html: MODULE_RECOVERY_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
