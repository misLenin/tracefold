"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[Tracefold global error]", error);
  }, [error]);

  return (
    <html lang="zh-CN">
      <body>
        <main className="runtime-error" role="alert">
          <span className="runtime-error__code">GLOBAL / RECOVERY</span>
          <h1>界面加载中断</h1>
          <p>错误已经被拦截。请重新加载当前页面；若页面资源刚刚更新，刷新后会自动获取最新模块。</p>
          <div className="runtime-error__actions">
            <button className="button button--primary" type="button" onClick={() => window.location.reload()}>
              重新加载页面
            </button>
            <button className="button button--secondary" type="button" onClick={reset}>重试渲染</button>
          </div>
          <details>
            <summary>错误信息</summary>
            <code>{error.digest ? `错误编号：${error.digest}` : "全局运行时错误已记录。"}</code>
          </details>
        </main>
      </body>
    </html>
  );
}
