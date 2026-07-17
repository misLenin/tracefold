"use client";

import Link from "next/link";
import { useEffect } from "react";

function isDynamicModuleFailure(error: Error & { digest?: string }) {
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError/iu.test(
    `${error.name}\n${error.message}`,
  );
}

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const moduleFailure = isDynamicModuleFailure(error);

  useEffect(() => {
    console.error("[Tracefold route error]", error);
  }, [error]);

  function recover() {
    if (moduleFailure) {
      window.location.reload();
      return;
    }
    reset();
  }

  return (
    <main className="runtime-error" role="alert">
      <span className="runtime-error__code">RUNTIME / RECOVERY</span>
      <h1>{moduleFailure ? "页面模块刚刚更新" : "当前页面没有完成加载"}</h1>
      <p>
        {moduleFailure
          ? "页面资源已经恢复，但浏览器仍保留了上一次失败的模块记录。重新加载即可继续，项目草稿仍保存在当前会话。"
          : "Tracefold 已拦截这次异常，没有继续显示空白页面。你可以重试当前页面，或返回导入入口。"}
      </p>
      <div className="runtime-error__actions">
        <button className="button button--primary" type="button" onClick={recover}>
          {moduleFailure ? "重新加载页面" : "重试"}
        </button>
        <Link className="button button--secondary" href="/projects/new?step=import">返回导入入口</Link>
      </div>
      <details>
        <summary>错误信息</summary>
        <code>
          {moduleFailure
            ? error.message
            : error.digest
              ? `错误编号：${error.digest}`
              : "运行时错误已记录，请重试当前页面。"}
        </code>
      </details>
    </main>
  );
}
