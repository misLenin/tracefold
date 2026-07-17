"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Arrow } from "../../../components/ui/TracefoldUI";
import {
  buildExportPackage,
  buildExportPackagePlan,
  summarizeExportPackagePlan,
  type BuiltExportPackage,
  type ExportPackageFormat,
} from "../../../lib/tracepilot/export-package";
import type { ImportedProjectAnalysis } from "../../../lib/tracepilot/domain";
import { AppChrome } from "../AppChrome";
import { useDemoSession } from "../demo/DemoSessionProvider";

const formatOptions: Array<{
  id: ExportPackageFormat;
  eyebrow: string;
  title: string;
  description: string;
}> = [
  {
    id: "agent",
    eyebrow: "推荐 · 继续项目",
    title: "交给下一位 AI",
    description: "把目标、硬约束、未闭环、决策链和机器可读状态打成一个接力包。",
  },
  {
    id: "obsidian",
    eyebrow: "沉淀 · 长期回溯",
    title: "导入 Obsidian",
    description: "生成带 WikiLinks、属性、反向关系和 Agent 接力资料的完整 Vault。",
  },
];

const packageContents: Record<ExportPackageFormat, string[]> = {
  agent: [
    "AGENT_HANDOFF.md · 当前目标与恢复顺序",
    "OPEN_LOOPS.md · 4 个未闭环",
    "DECISIONS.md · 当前有效决策链",
    "DO_NOT_REPEAT.md · 已知失败与禁区",
    "PROJECT_STATE.json · 机器可读项目状态",
    "SOURCE_INDEX.json · 来源索引",
  ],
  obsidian: [
    "README-先打开这里.md · 中文开箱说明",
    "项目首页、当前状态与未闭环",
    "6 个模块 · 2 个决策 · 1 个失败复盘",
    "2 个放弃或被替代的计划 · 9 个证据索引",
    ".obsidian 图谱与应用预设",
    ".tracepilot 项目状态与 SHA-256 manifest",
    "完整 Agent-Handoff 接力目录",
  ],
};

function importedPackageContents(
  format: ExportPackageFormat,
  analysis: ImportedProjectAnalysis,
  includedNextSteps: number,
) {
  if (format === "agent") {
    return [
      `AGENT_HANDOFF.md · ${analysis.projectTitle} 接手顺序`,
      `PROJECT_MAP.md · ${analysis.modules.length} 个项目模块`,
      `DECISIONS_PENDING.md · ${analysis.counts.decision} 条当前方向`,
      `OPEN_LOOPS_PENDING.md · ${includedNextSteps} 项下一步随交接保留`,
      `ERRORS_AND_FAILURES.md · ${analysis.counts.error} 个已知问题`,
      `ABANDONED_PLANS.md · ${analysis.counts.abandoned} 个已停止方向`,
      "MODULES.md · 自动识别·待确认的项目模块",
      "PROJECT_STATE.json · 机器可读项目状态",
      `SOURCE_INDEX.json · ${analysis.sourceFiles.length} 条脱敏来源身份`,
    ];
  }
  return [
    `项目首页与当前状态 · ${analysis.projectTitle}`,
    `${analysis.modules.length} 个项目模块 · ${analysis.findings.length} 个状态节点`,
    `${analysis.counts.decision} 条当前方向 · ${includedNextSteps} 项下一步随交接保留`,
    `${analysis.counts.error} 个已知问题 · ${analysis.counts.abandoned} 个已停止方向`,
    `${analysis.sourceFiles.length} 条来源身份 · 使用 SRC ID 区分同名文件`,
    "Obsidian 图谱配置与 Agent 接力目录",
    "机器可读项目状态与 SHA-256 manifest",
  ];
}

function triggerDownload(pkg: BuiltExportPackage) {
  const buffer = pkg.bytes.slice().buffer as ArrayBuffer;
  const blob = new Blob([buffer], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = pkg.filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function ExportPage() {
  const query = useSearchParams();
  const routeParams = useParams<{ projectId: string }>();
  const router = useRouter();
  const {
    state,
    hydrated,
    recordExport,
    setIncludeUnreviewedNextSteps,
  } = useDemoSession();
  const projectId = Array.isArray(routeParams.projectId) ? routeParams.projectId[0] : routeParams.projectId;
  const isImportedRoute = projectId.startsWith("import-");
  const analysis = isImportedRoute && state.importedAnalysis?.id === projectId ? state.importedAnalysis : null;
  const format: ExportPackageFormat = query.get("format") === "obsidian" ? "obsidian" : "agent";
  const active = formatOptions.find((item) => item.id === format)!;
  const projectRoute = `/projects/${projectId}`;
  const nextStepSummary = useMemo(() => {
    const nextSteps = analysis?.findings.filter((finding) => finding.kind === "open_loop") ?? [];
    const kept = nextSteps.filter((finding) => state.findingDispositions[finding.id] === "kept").length;
    const excluded = nextSteps.filter((finding) => state.findingDispositions[finding.id] === "ignored").length;
    const unreviewed = nextSteps.length - kept - excluded;
    return {
      total: nextSteps.length,
      included: kept + (state.includeUnreviewedNextSteps ? unreviewed : 0),
      excluded: excluded + (state.includeUnreviewedNextSteps ? 0 : unreviewed),
    };
  }, [analysis, state.findingDispositions, state.includeUnreviewedNextSteps]);
  const exportContents = analysis
    ? importedPackageContents(format, analysis, nextStepSummary.included)
    : packageContents[format];
  const dispositionSummary = useMemo(() => {
    const relevantIds = new Set(analysis?.findings.map((finding) => finding.id) ?? []);
    const values = Object.entries(state.findingDispositions)
      .filter(([findingId]) => relevantIds.has(findingId))
      .map(([, disposition]) => disposition);
    const kept = values.filter((value) => value === "kept").length;
    const ignored = values.filter((value) => value === "ignored").length;
    return {
      kept,
      ignored,
      pending: Math.max(0, (analysis?.findings.length ?? 0) - kept - ignored),
    };
  }, [analysis, state.findingDispositions]);
  const packageSummaries = useMemo(() => ({
    agent: summarizeExportPackagePlan(buildExportPackagePlan("agent", analysis ?? undefined, state.findingDispositions, state.includeUnreviewedNextSteps)),
    obsidian: summarizeExportPackagePlan(buildExportPackagePlan("obsidian", analysis ?? undefined, state.findingDispositions, state.includeUnreviewedNextSteps)),
  }), [analysis, state.findingDispositions, state.includeUnreviewedNextSteps]);
  const activeSummary = packageSummaries[format];
  const [building, setBuilding] = useState(false);
  const [completed, setCompleted] = useState<BuiltExportPackage | null>(null);
  const [completedAt, setCompletedAt] = useState("");
  const [error, setError] = useState("");

  function selectFormat(id: ExportPackageFormat) {
    router.replace(`${projectRoute}/export?format=${id}`);
    setCompleted(null);
    setError("");
  }

  async function download() {
    setBuilding(true);
    setError("");
    try {
      const pkg = await buildExportPackage(
        format,
        analysis ?? undefined,
        state.findingDispositions,
        state.includeUnreviewedNextSteps,
      );
      triggerDownload(pkg);
      recordExport({
        id: `export-${Date.now()}`,
        format,
        createdAt: new Date().toISOString(),
        snapshotId: analysis ? "imported-draft" : state.currentSnapshotId,
      });
      setCompleted(pkg);
      setCompletedAt(new Date().toLocaleString("zh-CN", { hour12: false }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "导出失败，请重试。");
    } finally {
      setBuilding(false);
    }
  }

  if (isImportedRoute && !hydrated) {
    return <AppChrome compact><main className="workspace-expired"><p>正在恢复导入结果…</p></main></AppChrome>;
  }

  if (isImportedRoute && !analysis) {
    return (
      <AppChrome compact>
        <main className="workspace-expired">
          <span>导入结果仅保存在当前浏览器会话</span>
          <h1>无法恢复这个项目草稿</h1>
          <p>请重新导入对话记录或项目文件，再生成项目专属导出包。</p>
          <Link className="button button--primary" href="/projects/new?step=import">重新导入 <Arrow /></Link>
        </main>
      </AppChrome>
    );
  }

  return (
    <AppChrome compact>
      <main className="export-page export-page--focused">
        <header className="export-header export-header--focused">
          <button
            className="back-link"
            type="button"
            onClick={() => router.push(`${projectRoute}?view=overview&node=${analysis ? "import-source" : "correlation"}`)}
          >
            <Arrow direction="left" /> 返回项目概览
          </button>
          <span className="page-kicker">{analysis
            ? dispositionSummary.kept + dispositionSummary.ignored > 0
              ? `${dispositionSummary.kept} 条已保留 · ${dispositionSummary.ignored} 条已忽略`
              : "导入结果 · 自动识别 · 待你确认"
            : "Snapshot V2 · 可验证导出"}</span>
          <h1>{analysis ? `导出「${analysis.projectTitle}」` : "这份项目状态，下一步交给谁？"}</h1>
          <p>{analysis
            ? `已把 ${analysis.fileCount} 个来源整理成 ${analysis.modules.length} 个项目模块和 ${analysis.findings.length} 个状态节点，帮助接手者快速看清现在怎么做、接下来做什么、哪些坑别再踩。`
            : "选择使用目标。Tracefold 会保留来源、失败、未完成事项与人工权限边界。"}</p>
        </header>

        <section className="export-goal-grid" aria-label="选择导出目标">
          {formatOptions.map((item) => (
            <button
              key={item.id}
              className={`export-goal-card ${format === item.id ? "is-active" : ""}`}
              type="button"
              aria-pressed={format === item.id}
              onClick={() => selectFormat(item.id)}
            >
              <span>{item.eyebrow}</span>
              <b>{analysis ? `项目专属${item.id === "agent" ? " Agent 接力包" : " Obsidian Vault"}` : item.title}</b>
              <p>{analysis
                ? item.id === "agent"
                  ? "让下一位 AI 直接看清当前方向、下一步、已知问题和已停止方向，同时保留来源与确认边界。"
                  : "把项目状态变成可回溯的 Vault，以项目模块、四类状态与来源建立双向关系。"
                : item.description}</p>
              <small>{packageSummaries[item.id].files} 个文件 · {packageSummaries[item.id].markdownFiles} Markdown · {packageSummaries[item.id].jsonFiles} JSON</small>
              <i aria-hidden="true">{format === item.id ? "已选择" : "选择"}</i>
            </button>
          ))}
        </section>

        <section className="export-package-card">
          <div className="export-package-copy">
            <span className="eyebrow">将要生成</span>
            <h2>{analysis
              ? `${analysis.projectTitle} · ${format === "agent" ? "Agent 接力包" : "Obsidian Vault"}`
              : `${active.title}接力包`}</h2>
            <p>
              {format === "agent"
                ? analysis
                  ? "下一位 AI 先看当前方向，再从下一步继续，并避开已知问题与已停止方向；所有自动识别内容仍需确认。"
                  : "下一位 AI 先读交接说明，再按未闭环顺序继续；不会误把待审结果写成已完成。"
                : analysis
                  ? "解压后作为项目专属 Vault 打开；项目模块、四类状态和来源可通过 WikiLinks 回溯。"
                  : "解压后直接作为 Vault 打开；项目、模块、决策、失败与证据可通过 WikiLinks 相互回溯。"}
            </p>
            <ul>
              {exportContents.map((item) => <li key={item}>{item}</li>)}
            </ul>
            {analysis && (
              <label className={`export-next-step-policy ${state.includeUnreviewedNextSteps ? "is-checked" : ""}`}>
                <input
                  type="checkbox"
                  checked={state.includeUnreviewedNextSteps}
                  onChange={(event) => {
                    setIncludeUnreviewedNextSteps(event.target.checked);
                    setCompleted(null);
                  }}
                />
                <span><b>未处理的下一步也随包导出</b><small>默认开启；它们仍保留“自动识别”标记，不会变成已确认事实。</small></span>
                <strong>{nextStepSummary.included} / {nextStepSummary.total} 项</strong>
              </label>
            )}
            {format === "obsidian" && (
              <section className="obsidian-open-guide" aria-labelledby="obsidian-open-title">
                <div>
                  <span className="eyebrow">下载后怎么打开</span>
                  <h3 id="obsidian-open-title">只需选择解压后的内层 Vault 文件夹</h3>
                </div>
                <ol>
                  <li><b>解压 ZIP</b><span>不要直接把压缩包拖进 Obsidian。</span></li>
                  <li><b>打开“管理仓库”</b><span>选择“将本地文件夹作为仓库打开”。</span></li>
                  <li><b>选择 Obsidian-Vault</b><span>进入后先读“README-先打开这里”。</span></li>
                </ol>
              </section>
            )}
            <details className="export-detail-list">
              <summary>查看保留的事实边界</summary>
              {analysis ? (
                <div>
                  <p><b>保留：</b>{analysis.fileCount} 个来源、{analysis.modules.length} 个项目模块，以及当前方向、下一步、已知问题和已停止方向。</p>
                  <p><b>整理状态：</b>{dispositionSummary.kept} 条已保留、{dispositionSummary.ignored} 条已忽略、{dispositionSummary.pending} 条待确认。保留表示纳入交接，不等于外部事实已经验证。</p>
                  <p><b>下一步：</b>{nextStepSummary.included} 项进入行动清单，{nextStepSummary.excluded} 项不进入主清单；所有条目仍保留在机器可读审计记录中。</p>
                  <p><b>原文：</b>{analysis.importMode === "project" ? "项目文件" : "对话记录"}留在本机，导出包只包含结构化状态、来源索引与最长 240 字的脱敏摘录。</p>
                </div>
              ) : (
                <div>
                  <p><b>保留：</b>209 项已验证、43 项未覆盖、4 个未闭环、0 个最终候选。</p>
                  <p><b>不外推：</b>Sharpe 1.91 / Fitness 1.61 仍是来源陈述，self-corr 尚未确认。</p>
                  <p><b>权限：</b>自动 simulation 允许；最终提交只能由人执行。</p>
                </div>
              )}
            </details>
          </div>

          <aside className="export-package-summary" aria-label="导出摘要">
            <strong>{activeSummary.files}</strong>
            <span>个实际文件</span>
            <div><b>{activeSummary.markdownFiles}</b><small>Markdown</small></div>
            <div><b>{activeSummary.jsonFiles}</b><small>JSON</small></div>
            <p>{analysis
              ? `${analysis.fileCount} 个来源、${analysis.modules.length} 个项目模块与 ${nextStepSummary.included} 项下一步将写入交接主清单。`
              : "每个文件进入压缩包前都会计算 SHA-256；Obsidian 包同时写入 manifest。"}</p>
          </aside>

          <div className="export-primary-action">
            <button
              className="button button--primary button--large"
              type="button"
              disabled={building}
              onClick={download}
            >
              {building
                ? "正在生成…"
                : analysis
                  ? `生成并下载 ${activeSummary.files} 文件的项目专属 ${format === "agent" ? "Agent" : "Obsidian"} ZIP`
                  : `生成并下载 ${activeSummary.files} 文件 ZIP`} {!building && <Arrow />}
            </button>
            <span>{analysis
              ? `只导出「${analysis.projectTitle}」的结构化状态与脱敏短摘录；凭据和绝对路径会再次尽力脱敏，不包含完整${analysis.importMode === "project" ? "项目文件原文" : "聊天原文"}。`
              : "只导出脱敏后的结构化状态，不包含原始数据库、凭据或聊天原文。"}</span>
          </div>
        </section>

        {error && <div className="export-error" role="alert">{error}</div>}

        {completed && (
          <section className="export-success" role="status">
            <div className="export-success-mark" aria-hidden="true">✓</div>
            <div>
              <span className="eyebrow">导出完成</span>
              <h2>{completed.filename}</h2>
              <p>
                {analysis ? "项目状态" : "Snapshot V2"} · {completed.files.length} 个文件 · {completed.markdownFiles} Markdown · {completed.jsonFiles} JSON · {completedAt}
              </p>
            </div>
            <div className="export-success-checks">
              <span>✓ 文件数一致</span>
              <span>✓ SHA-256 已计算</span>
              <span>✓ 未知项已保留</span>
            </div>
            <button className="button button--secondary" type="button" onClick={() => triggerDownload(completed)}>
              再次下载
            </button>
            <details className="export-manifest-preview">
              <summary>查看实际生成的文件</summary>
              <div>
                {completed.files.map((file) => (
                  <p key={file.path}>
                    <code>{file.path}</code>
                    <span>{file.bytes.toLocaleString()} B · {file.sha256.slice(0, 10)}…</span>
                  </p>
                ))}
              </div>
            </details>
          </section>
        )}
      </main>
    </AppChrome>
  );
}
