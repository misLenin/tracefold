"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Arrow, EvidenceTag } from "../../../components/ui/TracefoldUI";
import type {
  FindingDisposition,
  ImportFinding,
  ImportFindingKind,
  ImportedProjectAnalysis,
} from "../../../lib/tracepilot/domain";
import { decisionEvents, openLoops } from "../../../lib/tracepilot/fixture";
import { AppChrome } from "../AppChrome";
import { useDemoSession } from "../demo/DemoSessionProvider";
import {
  RelationGraph,
  type RelationGraphEdge,
  type RelationGraphNode,
  type RelationGraphStage,
  TRACEPILOT_RELATION_NODES,
} from "./RelationGraph";

const importedFindingLabels: Record<ImportFindingKind, string> = {
  decision: "当前方向",
  open_loop: "下一步",
  abandoned: "已停止方向",
  error: "已知问题",
};

const importedFindingPurpose: Record<ImportFindingKind, string> = {
  decision: "说明项目现在按什么方案或规则继续，避免重复讨论。",
  open_loop: "默认随导出交给下一位执行者；只有明显误判时才需要排除。",
  abandoned: "保留已经取消、暂停或被替代的路线，避免它被重新启动。",
  error: "记录失败、报错或没有生效的地方，避免重复踩坑。",
};

const importedFindingAction: Record<ImportFindingKind, string> = {
  decision: "保留为当前方向",
  open_loop: "纳入导出",
  abandoned: "保留为旧路线",
  error: "保留为项目经验",
};

function findingExcerpt(
  analysis: ImportedProjectAnalysis,
  kind: ImportFindingKind,
  dispositions: Readonly<Record<string, FindingDisposition>> = {},
) {
  return analysis.findings.find((item) => item.kind === kind && dispositions[item.id] !== "ignored")?.excerpt;
}

function findingEvidence(
  analysis: ImportedProjectAnalysis,
  kind: ImportFindingKind,
  dispositions: Readonly<Record<string, FindingDisposition>> = {},
) {
  const evidence = analysis.findings
    .filter((item) => item.kind === kind && dispositions[item.id] !== "ignored")
    .slice(0, 3)
    .map((item) => item.excerpt);
  if (evidence.length > 0) return evidence;
  return analysis.findings.some((item) => item.kind === kind)
    ? ["这一类自动识别结果已全部忽略"]
    : ["本次导入未识别到明确记录"];
}

function findingReviewCounts(
  analysis: ImportedProjectAnalysis,
  kind: ImportFindingKind,
  dispositions: Readonly<Record<string, FindingDisposition>>,
) {
  const findings = analysis.findings.filter((finding) => finding.kind === kind);
  const kept = findings.filter((finding) => dispositions[finding.id] === "kept").length;
  const ignored = findings.filter((finding) => dispositions[finding.id] === "ignored").length;
  return { total: findings.length, kept, ignored, pending: findings.length - kept - ignored };
}

function findingCountDetail(
  analysis: ImportedProjectAnalysis,
  kind: ImportFindingKind,
  dispositions: Readonly<Record<string, FindingDisposition>>,
) {
  const counts = findingReviewCounts(analysis, kind, dispositions);
  if (counts.kept + counts.ignored === 0) return `${counts.total} 条 · 待确认`;
  return `${counts.kept} 保留 · ${counts.pending} 待确认 · ${counts.ignored} 忽略`;
}

const IMPORTED_GRAPH_STAGES: readonly RelationGraphStage[] = [
  { id: "source", index: "01", label: "项目现状", description: "现在处于什么状态" },
  { id: "structure", index: "02", label: "当前与下一步", description: "现在怎么做，接下来做什么" },
  { id: "findings", index: "03", label: "经验与避坑", description: "问题、失败与已停止方向" },
  { id: "review", index: "04", label: "继续工作", description: "带着状态与来源继续项目" },
];

function buildImportedGraph(
  analysis: ImportedProjectAnalysis,
  dispositions: Readonly<Record<string, FindingDisposition>>,
): {
  nodes: RelationGraphNode[];
  edges: RelationGraphEdge[];
  stages: readonly RelationGraphStage[];
} {
  const isProjectImport = analysis.importMode === "project";
  const moduleNames = analysis.aiOverview?.keyThemes.length
    ? analysis.aiOverview.keyThemes
    : analysis.modules.map((module) => module.title);
  const moduleSummary = moduleNames.length > 8
    ? `${moduleNames.slice(0, 8).join("、")}，另有 ${moduleNames.length - 8} 个`
    : moduleNames.join("、");
  const ignoredFindingCount = analysis.findings.filter((finding) => dispositions[finding.id] === "ignored").length;
  const nodes: RelationGraphNode[] = [
    {
      id: "import-source",
      label: "项目现状",
      detail: `${analysis.modules.length} 个模块 · ${analysis.findings.length - ignoredFindingCount} 条可用线索`,
      description: analysis.aiOverview?.summary ?? (isProjectImport
        ? `已从 ${analysis.fileCount} 个本地项目文件中整理出结构、当前方向、下一步与项目经验。`
        : `已从 ${analysis.messageCount} 条消息中整理出当前方向、下一步与项目经验。`),
      evidence: [analysis.sourceLabel, `${analysis.fileCount} 个来源`],
      nextAction: analysis.aiOverview?.nextSteps[0] ?? "先查看下一步，再按需回到来源核对原文。",
      type: "evidence",
      status: "active",
      x: 108,
      y: 324,
      z: 90,
      labelPosition: "right",
      stageId: "source",
    },
    {
      id: "conversation-structure",
      label: "项目模块",
      detail: `${analysis.modules.length} 个模块`,
      description: moduleNames.length > 0
        ? moduleSummary
        : "尚未从目录、文件名或对话主题中整理出稳定的项目模块。",
      evidence: isProjectImport
        ? [analysis.projectTitle, `纳入 ${analysis.fileCount} 个项目文件`]
        : [`人类消息 ${analysis.humanMessageCount}`, `AI 消息 ${analysis.assistantMessageCount}`],
      nextAction: "选择模块，查看与它相关的方向、下一步和项目经验。",
      type: "module",
      status: "pending",
      x: 354,
      y: 212,
      z: -54,
      labelPosition: "above",
      stageId: "structure",
    },
    {
      id: "import-decisions",
      label: "当前方向",
      detail: findingCountDetail(analysis, "decision", dispositions),
      description: findingExcerpt(analysis, "decision", dispositions) ?? "尚未发现明确的方案选择或当前规则。",
      evidence: findingEvidence(analysis, "decision", dispositions),
      nextAction: "确认哪些方向仍然有效；被后续方案替代的内容转入历史脉络。",
      type: "decision",
      status: "pending",
      x: 510,
      y: 112,
      z: -96,
      labelPosition: "right",
      stageId: "structure",
    },
    {
      id: "import-errors",
      label: "已知问题",
      detail: findingCountDetail(analysis, "error", dispositions),
      description: findingExcerpt(analysis, "error", dispositions) ?? "尚未发现明确的失败、报错或未生效记录。",
      evidence: findingEvidence(analysis, "error", dispositions),
      nextAction: "补充是否已解决和解决办法；未解决的问题转入下一步。",
      type: "failure",
      status: "pending",
      x: 914,
      y: 214,
      z: 30,
      labelPosition: "right",
      stageId: "findings",
    },
    {
      id: "import-abandoned",
      label: "已停止方向",
      detail: findingCountDetail(analysis, "abandoned", dispositions),
      description: findingExcerpt(analysis, "abandoned", dispositions) ?? "尚未发现明确取消、暂停或被替代的路线。",
      evidence: findingEvidence(analysis, "abandoned", dispositions),
      nextAction: "补充停止原因和替代方案，避免旧路线被重新启动。",
      type: "decision",
      status: "pending",
      x: 914,
      y: 430,
      z: 82,
      labelPosition: "right",
      stageId: "findings",
    },
    {
      id: "import-open-loops",
      label: "下一步",
      detail: findingCountDetail(analysis, "open_loop", dispositions),
      description: findingExcerpt(analysis, "open_loop", dispositions) ?? "尚未发现明确的待办、阻塞或待确认事项。",
      evidence: findingEvidence(analysis, "open_loop", dispositions),
      nextAction: "选择最优先的一项，并补充负责人、完成条件和阻塞原因。",
      type: "open_loop",
      status: "pending",
      x: 510,
      y: 520,
      z: -36,
      labelPosition: "right",
      stageId: "structure",
    },
    {
      id: "import-review",
      label: "经验与避坑",
      detail: `${analysis.counts.error + analysis.counts.abandoned} 条记录`,
      description: "把已知问题和已停止方向留作项目记忆，让下一位人类或 Agent 不必重新踩坑、重新讨论。",
      evidence: analysis.aiOverview
        ? ["本地规则预处理", "AI 深度整理已完成"]
        : ["解析器 local-rules-v1", "未调用大模型"],
      nextAction: "确认问题是否解决、旧方向为何停止；有价值的经验可以直接随项目导出。",
      type: "module",
      status: "pending",
      x: 734,
      y: 322,
      z: 74,
      labelPosition: "above",
      stageId: "review",
    },
    {
      id: "import-export",
      label: "继续工作",
      detail: "Agent / Obsidian",
      description: "把当前方向、下一步、经验与来源生成可继续工作的 Agent 或 Obsidian 交接包。",
      evidence: ["Agent 接力包", "Obsidian Vault"],
      nextAction: "选择交给下一位 Agent，或导出为 Obsidian 项目仓库。",
      type: "module",
      status: "active",
      x: 1138,
      y: 322,
      z: -18,
      labelPosition: "left",
      stageId: "review",
    },
  ];
  const edges: RelationGraphEdge[] = [
    { id: "state-modules", from: "import-source", to: "conversation-structure", label: "包含模块" },
    { id: "state-direction", from: "import-source", to: "import-decisions", label: "现在怎么做", bend: -12 },
    { id: "state-next", from: "import-source", to: "import-open-loops", label: "接下来做什么", bend: 12 },
    { id: "state-memory", from: "import-source", to: "import-review", label: "保留项目经验", bend: 24 },
    { id: "memory-errors", from: "import-review", to: "import-errors", label: "已知问题", bend: -8 },
    { id: "memory-stopped", from: "import-review", to: "import-abandoned", label: "已停止方向", bend: 8 },
    { id: "direction-handoff", from: "import-decisions", to: "import-export", label: "带上当前方向", bend: -34 },
    { id: "next-handoff", from: "import-open-loops", to: "import-export", label: "带上下一步", bend: 34 },
    { id: "memory-handoff", from: "import-review", to: "import-export", label: "带上项目经验" },
  ];
  const visibleNodeIds = new Set([
    "import-source",
    "conversation-structure",
    "import-decisions",
    "import-open-loops",
    "import-review",
    "import-errors",
    "import-abandoned",
    "import-export",
  ]);
  return { nodes: nodes.filter((node) => visibleNodeIds.has(node.id)), edges, stages: IMPORTED_GRAPH_STAGES };
}

function WorkspaceNavigation({ view, projectId, analysis }: { view: string; projectId: string; analysis?: ImportedProjectAnalysis | null }) {
  const router = useRouter();
  const isProjectImport = analysis?.importMode === "project";
  const items = analysis
    ? [
        { id: "overview", label: "概览" },
        { id: "next", label: "下一步" },
        { id: "history", label: "历史脉络" },
        { id: "sources", label: "来源" },
      ]
    : [
        { id: "overview", label: "项目地图" },
        { id: "replay", label: "决策回放" },
        { id: "open-loops", label: "未闭环" },
        { id: "sources", label: isProjectImport ? "项目文件" : "来源索引" },
      ];
  return (
    <nav className="workspace-tabs" aria-label="工作台视图">
      {items.map((item) => <button key={item.id} className={view === item.id ? "is-active" : ""} type="button" onClick={() => router.push(`/projects/${projectId}?view=${item.id}${item.id === "overview" ? `&node=${analysis ? "import-source" : "correlation"}` : ""}`)}>{item.label}{(item.id === "next" || item.id === "open-loops") && <span>{analysis?.counts.open_loop ?? 4}</span>}</button>)}
    </nav>
  );
}

function OverviewView({ selectedId, projectId, analysis }: { selectedId: string; projectId: string; analysis?: ImportedProjectAnalysis | null }) {
  const router = useRouter();
  const { state } = useDemoSession();
  const isProjectImport = analysis?.importMode === "project";
  const aiWarning = analysis?.warnings.find((warning) => warning.includes("AI 深度整理"));
  const importedGraph = analysis ? buildImportedGraph(analysis, state.findingDispositions) : null;
  const graphNodes = importedGraph?.nodes ?? TRACEPILOT_RELATION_NODES;
  const selectedNode = graphNodes.find((node) => node.id === selectedId) ?? graphNodes[0];
  const activeFindingCount = (kind: ImportFindingKind) => {
    if (!analysis) return 0;
    const counts = findingReviewCounts(analysis, kind, state.findingDispositions);
    return counts.total - counts.ignored;
  };
  return (
    <div className="workspace-focus">
      <section className="workspace-stage">
        <div className="state-summary state-summary--focused">
          <div>
            <span className="eyebrow">{analysis?.aiOverview ? "AI 深度整理" : analysis ? "本地整理" : "当前结论"}</span>
            <h1>{analysis?.aiOverview?.headline ?? (analysis
              ? isProjectImport
                ? `已从 ${analysis.fileCount} 个项目文件恢复出可继续工作的项目状态`
                : `已从 ${analysis.messageCount} 条消息恢复出可继续工作的项目状态`
              : "评测链路可用，准入仍被阻塞")}</h1>
            <p>{analysis?.aiOverview?.summary ?? (analysis
              ? `Tracefold 已整理出现在怎么做、接下来做什么，以及哪些坑不要再踩。${analysis.findings.length} 条线索可以一键保留或忽略。`
              : "主阻塞：self-correlation 待确认；Sharpe 1.91 / Fitness 1.61 仅为探针结果。")}</p>
            {analysis?.aiOverview && (
              <div className="ai-overview-next-steps" aria-label="AI 建议的下一步">
                {analysis.aiOverview.nextSteps.map((item, index) => (
                  <span key={`${index}-${item}`}><b>{String(index + 1).padStart(2, "0")}</b>{item}</span>
                ))}
              </div>
            )}
            {aiWarning && <span className="ai-overview-warning">{aiWarning}</span>}
            {analysis && (
              <div className="project-state-legend" aria-label="项目状态说明">
                <span><b>当前方向</b>现在按什么做</span>
                <span><b>下一步</b>接下来推进什么</span>
                <span><b>经验与避坑</b>哪些问题和旧路线别再重复</span>
              </div>
            )}
          </div>
          <div className="state-facts" aria-label="关键状态">
            {analysis ? (
              <>
                <span><b>{activeFindingCount("decision")}</b> 条当前方向</span>
                <span><b>{activeFindingCount("open_loop")}</b> 个下一步</span>
                <span><b>{activeFindingCount("error") + activeFindingCount("abandoned")}</b> 条经验线索</span>
              </>
            ) : (
              <>
                <span><b>1</b> 个阻塞模块</span>
                <span><b>4</b> 个未闭环</span>
                <span><b>0</b> 个最终候选</span>
              </>
            )}
          </div>
          <button className="button button--primary" type="button" onClick={() => router.push(`/projects/${projectId}?view=${analysis ? "next" : "open-loops"}`)}>
            {analysis ? "继续处理下一步" : "查看未闭环"} <Arrow />
          </button>
        </div>
        <RelationGraph
          selectedId={selectedNode.id}
          nodes={importedGraph?.nodes}
          edges={importedGraph?.edges}
          stages={importedGraph?.stages}
          ariaLabel={analysis ? `${analysis.projectTitle} 项目状态图` : "Factor Factory 项目空间图"}
          onSelect={(id) => router.replace(`/projects/${projectId}?view=overview&node=${id}`)}
        />
      </section>
    </div>
  );
}

function ProjectInsightCard({
  finding,
  disposition,
  defaultIncluded = false,
  onDisposition,
}: {
  finding: ImportFinding;
  disposition?: FindingDisposition;
  defaultIncluded?: boolean;
  onDisposition: (disposition: FindingDisposition | null) => void;
}) {
  const isNextStep = finding.kind === "open_loop";
  const statusLabel = disposition === "kept"
    ? isNextStep ? "已纳入导出" : "已保留"
    : disposition === "ignored"
      ? isNextStep ? "已排除" : "已忽略"
      : isNextStep
        ? defaultIncluded ? "自动识别 · 将随导出" : "自动识别 · 暂不导出"
        : "自动识别 · 待你确认";
  const nextStepIncluded = disposition === "kept" || (!disposition && defaultIncluded);
  return (
    <article className={`project-insight-card project-insight-card--${finding.kind} ${disposition ? `is-${disposition}` : ""}`}>
      <header>
        <span>{importedFindingLabels[finding.kind]}</span>
        <small aria-live="polite">{statusLabel}</small>
      </header>
      <h2>{finding.title.replace(/^[^·]+·\s*/u, "")}</h2>
      <p className="project-insight-purpose">{importedFindingPurpose[finding.kind]}</p>
      <details>
        <summary>查看原文与来源</summary>
        <blockquote>{finding.excerpt}</blockquote>
        <small>{finding.source} · {finding.role === "human" ? "人类" : finding.role === "assistant" ? "AI" : "项目记录"}</small>
      </details>
      <footer>
        {isNextStep ? (
          <button
            className={nextStepIncluded ? "is-quiet" : ""}
            type="button"
            onClick={() => onDisposition(nextStepIncluded ? "ignored" : defaultIncluded ? null : "kept")}
          >
            {nextStepIncluded ? "从导出中排除" : "纳入导出"}
          </button>
        ) : (
          <>
            <button type="button" onClick={() => onDisposition(disposition === "kept" ? null : "kept")}>
              {disposition === "kept" ? "取消保留" : importedFindingAction[finding.kind]}
            </button>
            <button className="is-quiet" type="button" onClick={() => onDisposition(disposition === "ignored" ? null : "ignored")}>
              {disposition === "ignored" ? "恢复" : "忽略"}
            </button>
          </>
        )}
      </footer>
    </article>
  );
}

function ReplayView({ analysis }: { analysis?: ImportedProjectAnalysis | null }) {
  const params = useSearchParams();
  const router = useRouter();
  const { state, setFindingDisposition } = useDemoSession();
  const selectedEvent = decisionEvents.find((event) => event.id === params.get("event")) ?? decisionEvents.at(-1)!;
  if (analysis) {
    const groups = [
      {
        id: "directions",
        title: "当前方向",
        description: "项目现在采用的方案、规则与边界。确认仍有效后，它们才能代表当前状态。",
        findings: analysis.findings.filter((finding) => finding.kind === "decision"),
      },
      {
        id: "issues",
        title: "已知问题",
        description: "曾经失败、报错或没有生效的地方。重点是补充它是否解决以及如何避免复发。",
        findings: analysis.findings.filter((finding) => finding.kind === "error"),
      },
      {
        id: "stopped",
        title: "已停止方向",
        description: "已经取消、暂停或被替代的路线。保留它们是为了避免旧方案被重新启动。",
        findings: analysis.findings.filter((finding) => finding.kind === "abandoned"),
      },
    ];
    return (
      <div className="simple-workspace-view project-history-view">
        <header><span className="page-kicker">项目记忆</span><h1>历史脉络</h1><p>这里保留“现在为什么这样做”和“哪些路不要再走”。自动识别只是线索，你只需保留有价值的内容或忽略误判。</p></header>
        {groups.map((group) => (
          <section className="project-insight-section" key={group.id}>
            <header><div><h2>{group.title}</h2><p>{group.description}</p></div><b>{group.findings.length}</b></header>
            <div className="project-insight-grid">
              {group.findings.length > 0 ? group.findings.map((finding) => (
                <ProjectInsightCard
                  key={finding.id}
                  finding={finding}
                  disposition={state.findingDispositions[finding.id]}
                  onDisposition={(disposition) => setFindingDisposition(finding.id, disposition)}
                />
              )) : <div className="project-insight-empty">暂未从记录中发现这一类信息。</div>}
            </div>
          </section>
        ))}
      </div>
    );
  }
  return (
    <div className="replay-view">
      <header className="replay-heading">
        <div><span className="page-kicker">DEC-20260713-Human-Submission-Gate</span><h1>从“Agent 自动最终提交”改为“自动评测 + 人工最终提交”</h1><p>按当时可见证据回放每一步，不把后来的信息倒灌到过去。</p></div>
        <div className="decision-status"><span>当前有效</span><b>人工已确认</b><small>替代早期自动提交意图</small></div>
      </header>
      <section className="current-decision"><div className="actor-dot actor-dot--human">人</div><div><span className="eyebrow">当前决定</span><p>系统可自动生成、校验、调用 BRAIN simulation、刷新相关性并准备清单；只有完整门通过后，才进入人工最终提交决定。</p></div></section>
      <div className="replay-layout">
        <section className="timeline-panel">
          <div className="timeline-scale"><span>早期意图</span><span>风险出现</span><span>门控建立</span><span>人工确认</span></div>
          <div className="timeline-line" />
          {decisionEvents.map((event) => (
            <button key={event.id} className={`timeline-event ${event.id === selectedEvent.id ? "is-active" : ""}`} type="button" onClick={() => router.replace(`/projects/factor-factory?view=replay&decision=auto-submit-policy&event=${event.id}`)}>
              <span className="timeline-step">{event.step}</span>
              <div><small>{event.time}</small><b>{event.title}</b><span>{event.actor}</span></div>
            </button>
          ))}
        </section>
        <aside className="event-inspector">
          <div className="event-index">STEP {selectedEvent.step} / {decisionEvents.length}</div>
          <div className="event-inspector-head"><EvidenceTag kind={selectedEvent.evidenceKind} /><span>{selectedEvent.state}</span></div>
          <h2>{selectedEvent.title}</h2>
          <p className="event-statement">{selectedEvent.statement}</p>
          <div className="event-meta"><span>角色</span><b>{selectedEvent.actor}</b><span>时间</span><b>{selectedEvent.time}</b></div>
          <section><span className="eyebrow">这一步改变了什么</span><p>{selectedEvent.impact}</p></section>
          {selectedEvent.id === "human-confirmed" && <div className="human-outcome"><b>当前有效结果</b><p>旧决策：已被替代</p><p>最终提交：保持人工门</p><p>是否可逆：可逆，但需重新审核风险</p></div>}
        </aside>
      </div>
    </div>
  );
}

function OpenLoopsView({ analysis }: { analysis?: ImportedProjectAnalysis | null }) {
  const {
    state,
    setFindingDisposition,
    setFindingDispositions,
    setIncludeUnreviewedNextSteps,
  } = useDemoSession();
  if (analysis) {
    const items = analysis.findings.filter((finding) => finding.kind === "open_loop");
    const itemIds = items.map((item) => item.id);
    const keptCount = items.filter((item) => state.findingDispositions[item.id] === "kept").length;
    const excludedCount = items.filter((item) => state.findingDispositions[item.id] === "ignored").length;
    const unreviewedCount = items.length - keptCount - excludedCount;
    const includedCount = keptCount + (state.includeUnreviewedNextSteps ? unreviewedCount : 0);
    return (
      <div className="simple-workspace-view project-next-view">
        <header><span className="page-kicker">继续工作</span><h1>下一步 · {items.length}</h1><p>这里是交接清单，不是审批队列。系统默认把所有未排除项带进导出，只有误判或已经失效的内容需要排除。</p></header>
        <section className="next-step-policy" aria-label="下一步导出规则">
          <label className={state.includeUnreviewedNextSteps ? "is-checked" : ""}>
            <input
              type="checkbox"
              checked={state.includeUnreviewedNextSteps}
              onChange={(event) => setIncludeUnreviewedNextSteps(event.target.checked)}
            />
            <span><b>未处理项默认随导出保留</b><small>即使直接导出，也会带上这些下一步，但仍标记为待确认。</small></span>
            <strong>{includedCount} 项将导出</strong>
          </label>
          <div className="next-step-bulk-actions">
            <span>已纳入 {includedCount} / {items.length} · 已排除 {excludedCount}</span>
            <div>
              <button type="button" disabled={items.length === 0} onClick={() => {
                setFindingDispositions(itemIds, null);
                setIncludeUnreviewedNextSteps(true);
              }}>全部纳入导出</button>
              <button type="button" disabled={items.length === 0} onClick={() => setFindingDispositions(itemIds, "ignored")}>全部排除</button>
            </div>
          </div>
        </section>
        {analysis.aiOverview && (
          <section className="ai-next-steps-panel">
            <span>AI 建议的优先顺序</span>
            <ol>{analysis.aiOverview.nextSteps.map((step) => <li key={step}>{step}</li>)}</ol>
          </section>
        )}
        <div className="project-insight-grid project-insight-grid--next">
          {items.length > 0 ? items.map((item) => (
            <ProjectInsightCard
              key={item.id}
              finding={item}
              disposition={state.findingDispositions[item.id]}
              defaultIncluded={state.includeUnreviewedNextSteps}
              onDisposition={(disposition) => setFindingDisposition(item.id, disposition)}
            />
          )) : <div className="project-insight-empty">暂未发现明确的下一步。可以回到概览，从项目模块中继续补充。</div>}
        </div>
      </div>
    );
  }
  return (
    <div className="simple-workspace-view">
      <header><h1>未闭环 · 4</h1></header>
      <div className="open-loop-grid">{openLoops.map((loop) => <article key={loop.id}><span>{loop.id}</span><h2>{loop.title}</h2><div><small>负责人</small><b>{loop.owner}</b></div><div><small>下一步</small><p>{loop.nextAction}</p></div></article>)}</div>
    </div>
  );
}

function SourcesView({ analysis }: { analysis?: ImportedProjectAnalysis | null }) {
  if (analysis) {
    const isProjectImport = analysis.importMode === "project";
    const visibleSources = analysis.sourceFiles.slice(0, 200);
    const hiddenSourceCount = analysis.sourceFiles.length - visibleSources.length;
    return (
      <div className="simple-workspace-view">
        <header><span className="page-kicker">证据回溯</span><h1>来源</h1><p>每条当前方向、下一步和项目经验都应该能回到这里核对原文。原始文件仍留在本机。</p></header>
        <div className="source-index-grid">
          {visibleSources.map((file, index) => (
            <article key={`${file}-${index}`}><EvidenceTag kind={isProjectImport ? "artifact_fact" : "source_statement"} /><h2>{file}</h2><p>{analysis.formatLabel} · {isProjectImport ? "项目文件留在本机" : "对话原文留在本机"}</p></article>
          ))}
          {hiddenSourceCount > 0 && (
            <article><EvidenceTag kind="artifact_fact" /><h2>另有 {hiddenSourceCount} 个来源</h2><p>完整来源索引会保留在 Agent Handoff 与 Obsidian 导出包中。</p></article>
          )}
          <article><EvidenceTag kind="artifact_fact" /><h2>{analysis.aiOverview ? "整理方式" : "本地整理"}</h2><p>{analysis.aiOverview ? "本地规则预处理 + AI 深度整理" : "本地规则整理"} · {analysis.findings.length} 条项目线索</p></article>
        </div>
      </div>
    );
  }
  return (
    <div className="simple-workspace-view">
      <header><h1>来源索引</h1></header>
      <div className="source-index-grid">
        <article><EvidenceTag kind="source_statement" /><h2>4 份项目文档</h2><p>保留作者、时间与原始语境，仅证明当时陈述。</p></article>
        <article><EvidenceTag kind="artifact_fact" /><h2>75 个核心文件</h2><p>证明该版本存在实现，不代表已验收。</p></article>
        <article><EvidenceTag kind="test_verification" /><h2>209 条冻结回执</h2><p>43 项无回执，状态保持未知。</p></article>
        <article><EvidenceTag kind="human_confirmation" /><h2>3 条当前审核</h2><p>人工决定已写入 Snapshot V2 审计记录。</p></article>
      </div>
    </div>
  );
}

export function Workspace() {
  const query = useSearchParams();
  const routeParams = useParams<{ projectId: string }>();
  const { state, hydrated } = useDemoSession();
  const projectId = Array.isArray(routeParams.projectId) ? routeParams.projectId[0] : routeParams.projectId;
  const isImportedRoute = projectId.startsWith("import-");
  const analysis = isImportedRoute && state.importedAnalysis?.id === projectId ? state.importedAnalysis : null;
  const requestedView = query.get("view") ?? "overview";
  const view = analysis
    ? requestedView === "replay" ? "history" : requestedView === "open-loops" ? "next" : requestedView
    : requestedView;
  const requestedNode = query.get("node") ?? query.get("module") ?? (analysis ? "import-source" : "correlation");
  const selectedId = requestedNode === "brain" ? "simulation" : requestedNode;

  if (isImportedRoute && !hydrated) {
    return <AppChrome compact><main className="workspace-expired"><p>正在恢复导入结果…</p></main></AppChrome>;
  }

  if (isImportedRoute && !analysis) {
    return (
      <AppChrome compact>
        <main className="workspace-expired">
          <span>导入结果仅保存在当前浏览器会话</span>
          <h1>本次导入已失效</h1>
          <Link className="button button--primary" href="/projects/new?step=import">重新导入 <Arrow /></Link>
        </main>
      </AppChrome>
    );
  }

  return (
    <AppChrome compact>
      <main className={`workspace-page workspace-page--${view}`}>
        <header className="workspace-header">
          <div><span className="workspace-project-type">{analysis ? analysis.importMode === "project" ? "本地项目" : "本机对话" : "AI 研究项目"}</span><h1>{analysis?.projectTitle ?? "Factor Factory"}</h1><span className="workspace-snapshot">{analysis ? analysis.aiOverview ? "AI 已整理 · 可继续工作" : "本地已整理 · 可继续工作" : state.currentSnapshotId === "snapshot-v2" ? "Snapshot V2 · 3/3 已确认" : "Draft 1 · 等待审核"}</span></div>
          <WorkspaceNavigation view={view} projectId={projectId} analysis={analysis} />
          <div className="workspace-actions">
            <Link className="button button--secondary" href={`/projects/${projectId}/export?format=agent`}>
              {analysis ? "导出项目" : "导出"} <Arrow />
            </Link>
          </div>
        </header>
        {view === "overview" && <div className="workspace-grid"><OverviewView selectedId={selectedId} projectId={projectId} analysis={analysis} /></div>}
        {(view === "replay" || view === "history") && <ReplayView analysis={analysis} />}
        {(view === "open-loops" || view === "next") && <OpenLoopsView analysis={analysis} />}
        {view === "sources" && <SourcesView analysis={analysis} />}
      </main>
    </AppChrome>
  );
}
