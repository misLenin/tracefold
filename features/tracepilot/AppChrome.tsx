"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { BrandMark } from "../../components/ui/TracefoldUI";
import { useDemoSession } from "./demo/DemoSessionProvider";

export function AppChrome({ children, compact = false, immersive = false }: { children: ReactNode; compact?: boolean; immersive?: boolean }) {
  const router = useRouter();
  const routeParams = useParams<{ projectId?: string | string[] }>();
  const { state, hydrated, resetDemo } = useDemoSession();
  const projectId = Array.isArray(routeParams.projectId) ? routeParams.projectId[0] : routeParams.projectId;
  const matchingImport = projectId?.startsWith("import-") && state.importedAnalysis?.id === projectId
    ? state.importedAnalysis
    : null;
  const projectName = matchingImport
    ? matchingImport.projectTitle
    : projectId?.startsWith("import-")
      ? "导入项目"
      : "新建项目";
  const projectStatus = matchingImport
    ? "解析草稿"
    : projectId?.startsWith("import-")
      ? hydrated ? "草稿不可用" : "正在恢复"
      : "等待导入";

  function handleReset() {
    resetDemo();
    router.push("/projects/new?step=import");
  }

  return (
    <div className={`app-shell app-shell--deep-space ${compact ? "app-shell--compact" : ""} ${immersive ? "app-shell--immersive" : ""}`}>
      <header className="topbar">
        <Link className="brand" href="/projects/new?step=import" aria-label="Tracefold 首页">
          <BrandMark />
          <span className="brand-word">Tracefold</span>
        </Link>
        <div className="topbar-center" aria-label="当前项目状态">
          <span className="project-dot" />
          <span>{projectName}</span>
          <span className="topbar-divider">/</span>
          <span className="snapshot-draft">{projectStatus}</span>
        </div>
        <nav className="topbar-actions" aria-label="全局导航">
          <button className="text-button" type="button" onClick={handleReset}>重新导入</button>
        </nav>
      </header>
      {children}
    </div>
  );
}
