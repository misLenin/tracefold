import type {
  FindingDisposition,
  ImportFinding,
  ImportFindingKind,
  ImportModuleCandidate,
  ImportedProjectAnalysis,
} from "../../../lib/tracepilot/domain";
import type {
  RelationGraphEdge,
  RelationGraphLabelPosition,
  RelationGraphNode,
  RelationGraphNodeType,
  RelationGraphStage,
} from "./RelationGraph";

export const IMPORTED_GRAPH_STAGES: readonly RelationGraphStage[] = [
  { id: "source", index: "01", label: "证据来源", description: "这些信息从哪里来" },
  { id: "structure", index: "02", label: "项目模块", description: "项目由哪些部分组成" },
  { id: "direction", index: "03", label: "当前方向", description: "记录中采用了什么方案" },
  { id: "outcome", index: "04", label: "后续状态", description: "下一步、问题与已停止路线" },
];

export const IMPORTED_GRAPH_LIMITS = {
  sourceNodes: 6,
  moduleNodes: 7,
  decisionNodes: 4,
  openLoopNodes: 4,
  errorNodes: 3,
  abandonedNodes: 3,
} as const;

const FINDING_META: Record<ImportFindingKind, {
  type: RelationGraphNodeType;
  typeLabel: string;
  stageId: "direction" | "outcome";
  edgeLabel: string;
  nextAction: string;
}> = {
  decision: {
    type: "decision",
    typeLabel: "方向候选",
    stageId: "direction",
    edgeLabel: "方向原文",
    nextAction: "回到原文确认它是否仍是当前方向；被替代的方案应转入历史脉络。",
  },
  open_loop: {
    type: "open_loop",
    typeLabel: "下一步",
    stageId: "outcome",
    edgeLabel: "待办原文",
    nextAction: "补充负责人、完成条件和阻塞项；未排除时会随交接包导出。",
  },
  error: {
    type: "failure",
    typeLabel: "已知问题",
    stageId: "outcome",
    edgeLabel: "问题原文",
    nextAction: "确认问题是否已经解决；未解决时把修复动作补入下一步。",
  },
  abandoned: {
    type: "decision",
    typeLabel: "已停止方向",
    stageId: "outcome",
    edgeLabel: "停止原文",
    nextAction: "记录停止原因和替代方案，避免旧路线被重新启动。",
  },
};

function stableHash(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function stableDepth(id: string, range = 82) {
  const numeric = Number.parseInt(stableHash(id).slice(0, 6), 36);
  return (numeric % (range * 2 + 1)) - range;
}

function unique(values: readonly string[]) {
  const seen = new Set<string>();
  return values.filter((value) => {
    const normalized = value.trim();
    if (!normalized || seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

function compact(value: string, maximum = 26) {
  const normalized = value.replace(/\s+/gu, " ").trim();
  if (normalized.length <= maximum) return normalized;
  return `${normalized.slice(0, Math.max(1, maximum - 1)).trimEnd()}…`;
}

function sourceDisplayName(value: string) {
  const segments = value.replace(/\\/gu, "/").split("/").filter(Boolean);
  return compact(segments.slice(-2).join("/") || value, 28);
}

function findingDisplayName(finding: ImportFinding) {
  const withoutCategory = finding.title.replace(/^[^·]{1,18}·\s*/u, "").trim();
  return compact(withoutCategory || finding.excerpt, 30);
}

function laneY(index: number, count: number, minimum = 92, maximum = 566) {
  if (count <= 1) return (minimum + maximum) / 2;
  return minimum + ((maximum - minimum) * index) / (count - 1);
}

function gridPosition(
  index: number,
  total: number,
  columns: readonly number[],
  minimumY = 96,
  maximumY = 556,
) {
  const columnCount = columns.length;
  const rows = Math.max(1, Math.ceil(total / columnCount));
  const row = Math.floor(index / columnCount);
  const column = index % columnCount;
  const isSingleLast = row === rows - 1 && total % columnCount === 1;
  return {
    x: isSingleLast ? columns.reduce((sum, value) => sum + value, 0) / columnCount : columns[column],
    y: laneY(row, rows, minimumY, maximumY),
    labelPosition: (isSingleLast || column === 0 ? "above" : "below") as RelationGraphLabelPosition,
  };
}

function nodeId(prefix: string, key: string) {
  return `${prefix}-${stableHash(key)}`;
}

function edgeId(from: string, to: string, label: string) {
  return `edge-${stableHash(`${from}|${to}|${label}`)}`;
}

function prioritizedFindings(
  findings: readonly ImportFinding[],
  dispositions: Readonly<Record<string, FindingDisposition>>,
) {
  return findings
    .map((finding, index) => ({ finding, index }))
    .filter(({ finding }) => dispositions[finding.id] !== "ignored")
    .sort((left, right) => {
      const leftKept = dispositions[left.finding.id] === "kept" ? 0 : 1;
      const rightKept = dispositions[right.finding.id] === "kept" ? 0 : 1;
      if (leftKept !== rightKept) return leftKept - rightKept;
      const leftConfidence = left.finding.confidence === "explicit" ? 0 : 1;
      const rightConfidence = right.finding.confidence === "explicit" ? 0 : 1;
      if (leftConfidence !== rightConfidence) return leftConfidence - rightConfidence;
      return left.index - right.index;
    })
    .map(({ finding }) => finding);
}

function boundedItems<T>(items: readonly T[], maximumNodes: number) {
  if (items.length <= maximumNodes) return { visible: [...items], hidden: [] as T[] };
  return {
    visible: items.slice(0, Math.max(1, maximumNodes - 1)),
    hidden: items.slice(Math.max(1, maximumNodes - 1)),
  };
}

function sourceFor(
  sourceName: string,
  sourceNodeIds: ReadonlyMap<string, string>,
  collapsedSourceNames: ReadonlySet<string>,
  collapsedSourceId: string | undefined,
) {
  return sourceNodeIds.get(sourceName)
    ?? (collapsedSourceNames.has(sourceName) ? collapsedSourceId : undefined);
}

function findingStatusLabel(finding: ImportFinding, disposition: FindingDisposition | undefined) {
  if (disposition === "kept") {
    return finding.kind === "open_loop" ? "已纳入 · 未核验" : "已保留 · 未核验";
  }
  return "自动识别 · 待确认";
}

function findingEvidence(finding: ImportFinding) {
  const role = finding.role === "human"
    ? "人类原文"
    : finding.role === "assistant"
      ? "AI 原文"
      : "项目记录";
  return [finding.source, `${role} · ${finding.confidence === "explicit" ? "明确表达" : "可能相关"}`];
}

function moduleSourceCounts(
  sourceName: string,
  modules: readonly ImportModuleCandidate[],
  findings: readonly ImportFinding[],
) {
  return {
    modules: modules.filter((module) => module.source === sourceName).length,
    findings: findings.filter((finding) => finding.source === sourceName).length,
  };
}

export function buildImportedGraph(
  analysis: ImportedProjectAnalysis,
  dispositions: Readonly<Record<string, FindingDisposition>> = {},
): {
  nodes: RelationGraphNode[];
  edges: RelationGraphEdge[];
  stages: readonly RelationGraphStage[];
} {
  const nodes: RelationGraphNode[] = [];
  const edges: RelationGraphEdge[] = [];
  const activeFindings = prioritizedFindings(analysis.findings, dispositions);
  const projectRootId = "import-source";

  nodes.push({
    id: projectRootId,
    label: compact(analysis.projectTitle, 30),
    detail: `${analysis.fileCount} 个来源 · ${analysis.modules.length} 个模块 · ${activeFindings.length} 条线索`,
    description: analysis.importMode === "project"
      ? "这是本次导入的项目入口。右侧分支只展示能够回溯到真实文件或记录的结构与状态线索。"
      : "这是本次导入的对话项目入口。右侧分支只展示能够回溯到真实会话来源的结构与状态线索。",
    evidence: [analysis.sourceLabel, analysis.formatLabel],
    nextAction: "沿来源分支查看模块、方向与后续状态；横向位置表示信息层级，不代表时间或因果。",
    type: "evidence",
    typeLabel: "项目",
    status: "active",
    statusLabel: "当前导入",
    x: 72,
    y: 330,
    z: stableDepth(projectRootId),
    labelPosition: "right",
    stageId: "source",
  });

  const sourceNames = unique([
    ...analysis.sourceFiles,
    ...analysis.modules.map((module) => module.source),
    ...activeFindings.map((finding) => finding.source),
  ]);
  const sourceBounds = boundedItems(sourceNames, IMPORTED_GRAPH_LIMITS.sourceNodes);
  const collapsedSourceNames = new Set(sourceBounds.hidden);
  const sourceNodeIds = new Map<string, string>();
  const sourceNodeTotal = sourceBounds.visible.length + (sourceBounds.hidden.length > 0 ? 1 : 0);

  sourceBounds.visible.forEach((sourceName, index) => {
    const id = nodeId("source", sourceName);
    const counts = moduleSourceCounts(sourceName, analysis.modules, activeFindings);
    sourceNodeIds.set(sourceName, id);
    nodes.push({
      id,
      label: sourceDisplayName(sourceName),
      detail: `${counts.modules} 个模块 · ${counts.findings} 条状态线索`,
      description: "该节点表示模块或线索来自这个文件/会话；来源关系不自动等于依赖或因果关系。",
      evidence: [sourceName],
      nextAction: "查看直接相邻节点，确认这个来源记录了哪些结构与项目状态。",
      type: "evidence",
      typeLabel: analysis.importMode === "project" ? "项目文件" : "会话来源",
      status: "verified",
      statusLabel: "已读取",
      x: 236,
      y: laneY(index, sourceNodeTotal),
      z: stableDepth(id),
      labelPosition: "right",
      stageId: "source",
    });
    edges.push({
      id: edgeId(projectRootId, id, "包含来源"),
      from: projectRootId,
      to: id,
      label: "包含来源",
      bend: (index - (sourceNodeTotal - 1) / 2) * 5,
    });
  });

  let collapsedSourceId: string | undefined;
  if (sourceBounds.hidden.length > 0) {
    collapsedSourceId = "source-more";
    const index = sourceNodeTotal - 1;
    nodes.push({
      id: collapsedSourceId,
      label: `其他 ${sourceBounds.hidden.length} 个来源`,
      detail: "为保持项目图可读性，较低优先级来源已折叠。",
      description: "折叠只影响图上展示；来源仍保留在来源列表和导出包中。",
      evidence: sourceBounds.hidden.slice(0, 4),
      nextAction: "在来源视图查看完整文件或会话清单。",
      type: "evidence",
      typeLabel: "来源汇总",
      status: "pending",
      statusLabel: "已折叠",
      x: 236,
      y: laneY(index, sourceNodeTotal),
      z: stableDepth(collapsedSourceId),
      labelPosition: "right",
      stageId: "source",
    });
    edges.push({
      id: edgeId(projectRootId, collapsedSourceId, "折叠来源"),
      from: projectRootId,
      to: collapsedSourceId,
      label: "折叠来源",
      bend: (index - (sourceNodeTotal - 1) / 2) * 5,
    });
  }

  const moduleBounds = boundedItems(analysis.modules, IMPORTED_GRAPH_LIMITS.moduleNodes);
  const moduleNodeTotal = moduleBounds.visible.length + (moduleBounds.hidden.length > 0 ? 1 : 0);
  moduleBounds.visible.forEach((module, index) => {
    const id = nodeId("module", `${module.id}|${module.title}|${module.source}`);
    const sourceId = sourceFor(module.source, sourceNodeIds, collapsedSourceNames, collapsedSourceId);
    nodes.push({
      id,
      label: compact(module.title, 28),
      detail: `结构线索 · ${sourceDisplayName(module.source)}`,
      description: "该模块来自标题、目录或文件名等结构信号，尚不代表系统已经理解其代码语义或真实依赖。",
      evidence: [module.source],
      nextAction: "回到来源确认模块职责；需要真实依赖图时再补充代码与运行证据。",
      type: "module",
      typeLabel: "模块",
      status: "pending",
      statusLabel: "结构线索",
      x: 448,
      y: laneY(index, moduleNodeTotal, 86, 574),
      z: stableDepth(id),
      labelPosition: index % 2 === 0 ? "right" : "left",
      stageId: "structure",
    });
    const from = sourceId ?? projectRootId;
    const label = sourceId ? "识别模块" : "未归属来源";
    edges.push({
      id: edgeId(from, id, label),
      from,
      to: id,
      label,
      bend: (index - (moduleNodeTotal - 1) / 2) * 4,
    });
  });

  if (moduleBounds.hidden.length > 0) {
    const id = "module-more";
    const index = moduleNodeTotal - 1;
    nodes.push({
      id,
      label: `其他 ${moduleBounds.hidden.length} 个模块`,
      detail: "较低优先级模块已折叠",
      description: "折叠节点只控制图的密度，不会删除完整模块清单。",
      evidence: moduleBounds.hidden.slice(0, 4).map((module) => module.title),
      nextAction: "在来源视图或导出包中查看完整模块清单。",
      type: "module",
      typeLabel: "模块汇总",
      status: "pending",
      statusLabel: "已折叠",
      x: 448,
      y: laneY(index, moduleNodeTotal, 86, 574),
      z: stableDepth(id),
      labelPosition: index % 2 === 0 ? "right" : "left",
      stageId: "structure",
    });
    edges.push({
      id: edgeId(projectRootId, id, "折叠模块"),
      from: projectRootId,
      to: id,
      label: "折叠模块",
    });
  }

  const limits: Record<ImportFindingKind, number> = {
    decision: IMPORTED_GRAPH_LIMITS.decisionNodes,
    open_loop: IMPORTED_GRAPH_LIMITS.openLoopNodes,
    error: IMPORTED_GRAPH_LIMITS.errorNodes,
    abandoned: IMPORTED_GRAPH_LIMITS.abandonedNodes,
  };
  const findingGroups = (Object.keys(FINDING_META) as ImportFindingKind[]).map((kind) => {
    const items = activeFindings.filter((finding) => finding.kind === kind);
    return { kind, ...boundedItems(items, limits[kind]) };
  });
  const decisionItems = findingGroups.find((group) => group.kind === "decision")!;
  const outcomeGroups = findingGroups.filter((group) => group.kind !== "decision");
  const decisionNodeTotal = decisionItems.visible.length + (decisionItems.hidden.length > 0 ? 1 : 0);
  const outcomeNodeTotal = outcomeGroups.reduce(
    (total, group) => total + group.visible.length + (group.hidden.length > 0 ? 1 : 0),
    0,
  );
  let decisionIndex = 0;
  let outcomeIndex = 0;
  const visibleFindingNodes: Array<{ id: string; finding: ImportFinding }> = [];

  const addFindingNode = (finding: ImportFinding) => {
    const meta = FINDING_META[finding.kind];
    const id = nodeId("finding", `${finding.id}|${finding.source}|${finding.title}`);
    const positionIndex = finding.kind === "decision" ? decisionIndex : outcomeIndex;
    const position = finding.kind === "decision"
      ? gridPosition(positionIndex, decisionNodeTotal, [658, 808], 154, 506)
      : gridPosition(positionIndex, outcomeNodeTotal, [922, 1100], 84, 574);
    if (finding.kind === "decision") decisionIndex += 1;
    else outcomeIndex += 1;
    const disposition = dispositions[finding.id];
    nodes.push({
      id,
      label: findingDisplayName(finding),
      detail: `${finding.confidence === "explicit" ? "明确表达" : "可能相关"} · ${findingStatusLabel(finding, disposition)}`,
      description: finding.excerpt,
      evidence: findingEvidence(finding),
      nextAction: meta.nextAction,
      type: meta.type,
      typeLabel: meta.typeLabel,
      status: "pending",
      statusLabel: findingStatusLabel(finding, disposition),
      x: position.x,
      y: position.y,
      z: stableDepth(id),
      labelPosition: position.labelPosition,
      stageId: meta.stageId,
      isPrimaryPath: finding.kind === "decision" || finding.kind === "open_loop",
    });
    const sourceId = sourceFor(finding.source, sourceNodeIds, collapsedSourceNames, collapsedSourceId);
    const from = sourceId ?? projectRootId;
    edges.push({
      id: edgeId(from, id, meta.edgeLabel),
      from,
      to: id,
      label: sourceId ? meta.edgeLabel : "未归属来源",
      bend: (positionIndex % 3 - 1) * 10,
    });
    visibleFindingNodes.push({ id, finding });
  };

  const addFindingCluster = (kind: ImportFindingKind, hidden: readonly ImportFinding[]) => {
    if (hidden.length === 0) return;
    const meta = FINDING_META[kind];
    const id = `finding-more-${kind}`;
    const positionIndex = kind === "decision" ? decisionIndex : outcomeIndex;
    const position = kind === "decision"
      ? gridPosition(positionIndex, decisionNodeTotal, [658, 808], 154, 506)
      : gridPosition(positionIndex, outcomeNodeTotal, [922, 1100], 84, 574);
    if (kind === "decision") decisionIndex += 1;
    else outcomeIndex += 1;
    nodes.push({
      id,
      label: `另有 ${hidden.length} 条${meta.typeLabel}`,
      detail: "为保持图可读性已折叠",
      description: "这些线索仍保留在概览、下一步或历史脉络中；这里只折叠图上节点。",
      evidence: unique(hidden.map((finding) => finding.source)).slice(0, 4),
      nextAction: "进入对应列表查看全部线索及原文。",
      type: meta.type,
      typeLabel: `${meta.typeLabel}汇总`,
      status: "pending",
      statusLabel: "已折叠",
      x: position.x,
      y: position.y,
      z: stableDepth(id),
      labelPosition: position.labelPosition,
      stageId: meta.stageId,
      isPrimaryPath: kind === "decision" || kind === "open_loop",
    });
    edges.push({
      id: edgeId(projectRootId, id, "折叠线索"),
      from: projectRootId,
      to: id,
      label: "折叠线索",
    });
  };

  decisionItems.visible.forEach((finding) => addFindingNode(finding));
  addFindingCluster("decision", decisionItems.hidden);
  outcomeGroups.forEach((group) => {
    group.visible.forEach((finding) => addFindingNode(finding));
    addFindingCluster(group.kind, group.hidden);
  });

  const findingOrder = new Map(analysis.findings.map((finding, index) => [finding, index] as const));
  const visibleBySource = new Map<string, Array<{ id: string; finding: ImportFinding }>>();
  visibleFindingNodes.forEach((item) => {
    const sourceItems = visibleBySource.get(item.finding.source) ?? [];
    sourceItems.push(item);
    visibleBySource.set(item.finding.source, sourceItems);
  });
  visibleBySource.forEach((sourceItems) => {
    sourceItems
      .sort((left, right) => (findingOrder.get(left.finding) ?? 0) - (findingOrder.get(right.finding) ?? 0))
      .forEach((item, index, orderedItems) => {
        if (index === 0) return;
        const previous = orderedItems[index - 1];
        edges.push({
          id: edgeId(previous.id, item.id, "同源记录顺序"),
          from: previous.id,
          to: item.id,
          label: "同源记录顺序",
          bend: index % 2 === 0 ? 16 : -16,
        });
      });
  });

  return { nodes, edges, stages: IMPORTED_GRAPH_STAGES };
}
