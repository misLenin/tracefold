"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";

export type RelationGraphNodeType =
  | "module"
  | "decision"
  | "failure"
  | "open_loop"
  | "evidence";

export type RelationGraphNodeStatus =
  | "verified"
  | "active"
  | "pending"
  | "blocked"
  | "superseded";

export type RelationGraphLabelPosition = "left" | "right" | "above" | "below";

export interface RelationGraphNode {
  id: string;
  label: string;
  detail: string;
  description?: string;
  evidence?: readonly string[];
  nextAction?: string;
  type: RelationGraphNodeType;
  status: RelationGraphNodeStatus;
  /** Horizontal position in graph-world coordinates. */
  x: number;
  /** Vertical position in graph-world coordinates. */
  y: number;
  /** Depth in graph-world coordinates. Negative values appear closer. */
  z?: number;
  labelPosition?: RelationGraphLabelPosition;
  /** Optional semantic stage used by imported-project flow maps. */
  stageId?: string;
  /** User-facing semantic label when the generic visual type is too broad. */
  typeLabel?: string;
  /** User-facing review label kept separate from the visual status token. */
  statusLabel?: string;
  /** Marks nodes that belong to the graph's primary traceable path. */
  isPrimaryPath?: boolean;
}

export interface RelationGraphEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  /** Positive and negative values separate otherwise-overlapping relations. */
  bend?: number;
}

export interface RelationGraphStage {
  id: string;
  index: string;
  label: string;
  description: string;
}

export interface RelationGraphProps {
  selectedId?: string;
  onSelect: (id: string) => void;
  nodes?: readonly RelationGraphNode[];
  edges?: readonly RelationGraphEdge[];
  stages?: readonly RelationGraphStage[];
  className?: string;
  ariaLabel?: string;
}

type FilterId = "all" | "path" | "decision_failure" | "open_loop";

interface ViewTransform {
  scale: number;
  x: number;
  y: number;
}

interface CameraRotation {
  yaw: number;
  pitch: number;
}

interface Size {
  width: number;
  height: number;
}

interface ProjectedNode {
  x: number;
  y: number;
  depth: number;
  depthScale: number;
}

const WORLD_CENTER = { x: 610, y: 330 };
const PERSPECTIVE = 820;
const VIEW_PADDING_X = 96;
const VIEW_PADDING_Y = 72;
const MIN_SCALE = 0.46;
const MAX_SCALE = 1.5;

const MAIN_PATH_IDS = new Set([
  "source-docs",
  "memory",
  "generation",
  "validation",
  "simulation",
  "batch-failure",
  "correlation",
  "corr-loop",
  "submit-gate",
  "handoff",
  "current-decision",
]);

export const TRACEPILOT_RELATION_NODES: readonly RelationGraphNode[] = [
  {
    id: "source-docs",
    label: "项目文档",
    detail: "4 份来源陈述",
    description: "记录项目最初目标、外部反馈和后续规则。它们证明当时如何描述项目，但不会自动成为已验证事实。",
    evidence: ["BRAIN_HANDOFF.md", "BRAIN_FEEDBACK_R1.md"],
    nextAction: "沿主链检查来源陈述后来被哪些产物或决定修正。",
    type: "evidence",
    status: "verified",
    x: 88,
    y: 118,
    z: 100,
    labelPosition: "right",
  },
  {
    id: "code-tests",
    label: "代码与测试",
    detail: "75 个文件 · 209 项回执",
    description: "代码与冻结回执共同证明门控行为；另有 43 个测试条目尚未被当前回执覆盖。",
    evidence: ["75 个 Python 文件", "209 项冻结测试回执"],
    nextAction: "运行剩余 43 项测试并冻结新的可复核回执。",
    type: "evidence",
    status: "verified",
    x: 94,
    y: 438,
    z: 70,
    labelPosition: "right",
  },
  {
    id: "memory",
    label: "记忆提取",
    detail: "2 个候选 · 0 个已激活",
    description: "从历史实验中抽取可复用模式，但候选尚未经过适用范围和失效条件审核。",
    evidence: ["历史模式记忆报告", "3,365 次历史实验"],
    nextAction: "审核 2 个候选的适用范围，再决定是否激活。",
    type: "module",
    status: "pending",
    x: 286,
    y: 104,
    z: -72,
    labelPosition: "above",
  },
  {
    id: "generation",
    label: "候选生成",
    detail: "3,365 次实验",
    description: "组合不同经济维度生成候选，并继承已确认的失败先验与权限边界。",
    evidence: ["候选生成日志", "304 类历史模式"],
    nextAction: "继续生成与首轮失败具有不同经济结构的候选。",
    type: "module",
    status: "verified",
    x: 438,
    y: 208,
    z: 18,
    labelPosition: "below",
  },
  {
    id: "validation",
    label: "静态校验",
    detail: "规则与测试链路可用",
    description: "在调用评测前执行语法、字段、单位和权限门检查，避免无效候选进入昂贵流程。",
    evidence: ["静态规则集", "冻结门控测试"],
    nextAction: "补齐尚未覆盖的边界测试。",
    type: "module",
    status: "verified",
    x: 608,
    y: 92,
    z: -38,
    labelPosition: "above",
  },
  {
    id: "simulation",
    label: "BRAIN 评测",
    detail: "自动模拟评测可用",
    description: "系统可自动提交候选进行模拟和指标评测，但不能自动执行最终 Alpha 提交。",
    evidence: ["BRAIN 模拟评测回执", "人工权限边界"],
    nextAction: "保留自动评测，并将最终提交维持为人工门。",
    type: "module",
    status: "active",
    x: 602,
    y: 300,
    z: -112,
    labelPosition: "left",
  },
  {
    id: "batch-failure",
    label: "首批失败",
    detail: "0 / 30 通过",
    description: "第一轮 30 个候选全部未通过：27 个 ISFAIL、3 个执行错误。当前根因仍属于待验证假设。",
    evidence: ["第一轮外部反馈", "27 项未通过 · 3 项执行错误"],
    nextAction: "保留为失败先验，并用受控 ablation 验证根因。",
    type: "failure",
    status: "blocked",
    x: 784,
    y: 264,
    z: 34,
    labelPosition: "right",
  },
  {
    id: "correlation",
    label: "相关性验证",
    detail: "self-corr 待刷新",
    description: "Sharpe 1.91 / Fitness 1.61 只是来源中的探针结果；self-correlation 未返回前不能完成准入判断。",
    evidence: ["Sharpe 1.91", "Fitness 1.61", "self-corr 字段缺失"],
    nextAction: "刷新真实 self-correlation；低于 0.7 后再进入统计审计。",
    type: "module",
    status: "pending",
    x: 782,
    y: 426,
    z: -86,
    labelPosition: "left",
  },
  {
    id: "corr-loop",
    label: "相关性未闭环",
    detail: "完成后才可审计",
    description: "关键探针缺少 self-correlation，是当前项目主阻塞，也是后续统计审计的前置条件。",
    evidence: ["准入门：self-corr < 0.7", "当前字段：待处理"],
    nextAction: "获取可信的相关性回执并写入新的项目快照。",
    type: "open_loop",
    status: "blocked",
    x: 990,
    y: 474,
    z: 62,
    labelPosition: "right",
  },
  {
    id: "submit-gate",
    label: "最终提交门",
    detail: "人工确认后提交",
    description: "自动生成、校验和模拟评测被允许；任何最终 Alpha 提交都必须由人作出明确决定。",
    evidence: ["禁止自动最终提交规则", "2026-07-15 人工确认"],
    nextAction: "所有验证门通过后，再请求人工最终确认。",
    type: "decision",
    status: "active",
    x: 974,
    y: 154,
    z: -22,
    labelPosition: "above",
  },
  {
    id: "handoff",
    label: "交接清单",
    detail: "34 个 Obsidian 文件",
    description: "把当前状态、证据、决定、失败和未闭环事项导出为可继续执行的项目知识库。",
    evidence: ["Obsidian 知识库压缩包", "AI 交接压缩包"],
    nextAction: "在交接前检查文件清单与哈希。",
    type: "module",
    status: "active",
    x: 1138,
    y: 104,
    z: 82,
    labelPosition: "left",
  },
  {
    id: "current-decision",
    label: "当前有效决定",
    detail: "取消自动最终提交",
    description: "当前决定替代早期自动提交意图：自动评测保留，自动最终提交取消。",
    evidence: ["人工审核记录", "项目快照 V2"],
    nextAction: "确保后续 AI 不会恢复已经被替代的旧计划。",
    type: "decision",
    status: "verified",
    x: 1120,
    y: 304,
    z: -106,
    labelPosition: "right",
  },
  {
    id: "coverage-loop",
    label: "测试覆盖缺口",
    detail: "43 项尚未覆盖",
    description: "252 个测试条目中只有 209 项存在冻结回执；其余条目仍是未知，而不是失败。",
    evidence: ["252 个测试条目", "209 项冻结回执"],
    nextAction: "运行剩余测试并生成新的可复核回执。",
    type: "open_loop",
    status: "pending",
    x: 486,
    y: 548,
    z: 96,
    labelPosition: "below",
  },
  {
    id: "audit-loop",
    label: "统计审计待办",
    detail: "相关性通过后启动",
    description: "候选级过拟合和重合审计依赖相关性先通过，因此当前尚未启动。",
    evidence: ["准入顺序约束", "self-corr 仍 pending"],
    nextAction: "相关性低于 0.7 后运行候选级统计审计。",
    type: "open_loop",
    status: "pending",
    x: 750,
    y: 586,
    z: 126,
    labelPosition: "below",
  },
  {
    id: "memory-loop",
    label: "记忆晋级待办",
    detail: "2 个候选待审核",
    description: "候选记忆尚未确认适用范围和失效条件，因此已激活记忆仍为 0。",
    evidence: ["2 个记忆候选", "0 个已激活记忆"],
    nextAction: "逐条审核候选记忆的适用范围与失效条件。",
    type: "open_loop",
    status: "pending",
    x: 264,
    y: 568,
    z: 48,
    labelPosition: "left",
  },
];

export const TRACEPILOT_RELATION_EDGES: readonly RelationGraphEdge[] = [
  { id: "docs-memory", from: "source-docs", to: "memory", label: "提取", bend: -10 },
  { id: "docs-gate", from: "source-docs", to: "submit-gate", label: "旧计划", bend: -74 },
  { id: "tests-validation", from: "code-tests", to: "validation", label: "验证", bend: -42 },
  { id: "memory-generation", from: "memory", to: "generation", label: "约束" },
  { id: "memory-loop", from: "memory", to: "memory-loop", label: "待晋级", bend: 20 },
  { id: "generation-validation", from: "generation", to: "validation", label: "静态检查" },
  { id: "generation-simulation", from: "generation", to: "simulation", label: "候选" },
  { id: "validation-correlation", from: "validation", to: "correlation", label: "进入门控", bend: 36 },
  { id: "validation-coverage", from: "validation", to: "coverage-loop", label: "43 未覆盖", bend: 44 },
  { id: "simulation-failure", from: "simulation", to: "batch-failure", label: "0 / 30" },
  { id: "failure-correlation", from: "batch-failure", to: "correlation", label: "触发复核" },
  { id: "failure-audit", from: "batch-failure", to: "audit-loop", label: "待审计", bend: 32 },
  { id: "correlation-loop", from: "correlation", to: "corr-loop", label: "待验证" },
  { id: "correlation-gate", from: "correlation", to: "submit-gate", label: "通过后解锁", bend: -26 },
  { id: "corr-loop-gate", from: "corr-loop", to: "submit-gate", label: "当前阻断", bend: 22 },
  { id: "gate-handoff", from: "submit-gate", to: "handoff", label: "人工门" },
  { id: "gate-decision", from: "submit-gate", to: "current-decision", label: "替代旧计划", bend: -20 },
  { id: "handoff-decision", from: "handoff", to: "current-decision", label: "形成快照" },
  { id: "coverage-decision", from: "coverage-loop", to: "current-decision", label: "保留风险", bend: 34 },
  { id: "audit-decision", from: "audit-loop", to: "current-decision", label: "尚未完成", bend: 26 },
];

const FILTERS: readonly { id: FilterId; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "path", label: "主链" },
  { id: "decision_failure", label: "决定与失败" },
  { id: "open_loop", label: "未闭环" },
];

const TYPE_LABELS: Record<RelationGraphNodeType, string> = {
  module: "模块",
  decision: "决定",
  failure: "失败",
  open_loop: "未闭环",
  evidence: "证据",
};

const STATUS_LABELS: Record<RelationGraphNodeStatus, string> = {
  verified: "已确认",
  active: "进行中",
  pending: "待处理",
  blocked: "阻塞",
  superseded: "已替代",
};

function displayTypeLabel(node: RelationGraphNode) {
  if (node.typeLabel) return node.typeLabel;
  if (!node.stageId) return TYPE_LABELS[node.type];
  if (node.type === "decision") return "方向";
  if (node.type === "open_loop") return "行动";
  if (node.type === "failure") return "问题";
  return TYPE_LABELS[node.type];
}

function displayStatusLabel(node: RelationGraphNode) {
  if (node.statusLabel) return node.statusLabel;
  if (!node.stageId) return STATUS_LABELS[node.status];
  if (node.status === "pending") return "待确认";
  if (node.status === "active") return "可继续";
  if (node.status === "verified") return "已整理";
  if (node.status === "superseded") return "已停止";
  return "受阻";
}

const TYPE_COLORS: Record<RelationGraphNodeType, string> = {
  module: "#d0d0d0",
  decision: "#ffffff",
  failure: "#686868",
  open_loop: "#a0a0a0",
  evidence: "#b8b8b8",
};

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

function connectedContext(baseIds: Set<string>, edges: readonly RelationGraphEdge[]) {
  const result = new Set(baseIds);
  edges.forEach((edge) => {
    if (baseIds.has(edge.from) || baseIds.has(edge.to)) {
      result.add(edge.from);
      result.add(edge.to);
    }
  });
  return result;
}

function directNeighbours(id: string | undefined, edges: readonly RelationGraphEdge[]) {
  const result = new Set<string>();
  if (!id) return result;
  edges.forEach((edge) => {
    if (edge.from === id) result.add(edge.to);
    if (edge.to === id) result.add(edge.from);
  });
  return result;
}

function projectNode(
  node: RelationGraphNode,
  camera: CameraRotation,
  time: number,
  index: number,
  shouldFloat: boolean,
): ProjectedNode {
  const phase = index * 1.31;
  const floatY = shouldFloat ? Math.sin(time * 0.62 + phase) * 4.5 : 0;
  const floatZ = shouldFloat ? Math.cos(time * 0.47 + phase) * 9 : 0;
  const x = node.x - WORLD_CENTER.x;
  const y = node.y - WORLD_CENTER.y + floatY;
  const z = (node.z ?? 0) + floatZ;
  const cosYaw = Math.cos(camera.yaw);
  const sinYaw = Math.sin(camera.yaw);
  const cosPitch = Math.cos(camera.pitch);
  const sinPitch = Math.sin(camera.pitch);
  const rotatedX = x * cosYaw + z * sinYaw;
  const yawDepth = -x * sinYaw + z * cosYaw;
  const rotatedY = y * cosPitch - yawDepth * sinPitch;
  const depth = y * sinPitch + yawDepth * cosPitch;
  const perspective = clamp(PERSPECTIVE / (PERSPECTIVE + depth), 0.76, 1.26);
  return {
    x: WORLD_CENTER.x + rotatedX * perspective,
    y: WORLD_CENTER.y + rotatedY * perspective,
    depth,
    depthScale: perspective,
  };
}

export function RelationGraph({
  selectedId,
  onSelect,
  nodes = TRACEPILOT_RELATION_NODES,
  edges = TRACEPILOT_RELATION_EDGES,
  stages = [],
  className = "",
  ariaLabel = "项目空间关系图",
}: RelationGraphProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cameraFrameRef = useRef<number | null>(null);
  const pendingCameraRef = useRef<CameraRotation>({ yaw: 0, pitch: 0 });
  const [filter, setFilter] = useState<FilterId>("all");
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [view, setView] = useState<ViewTransform>({ scale: 1, x: 0, y: 0 });
  const [camera, setCamera] = useState<CameraRotation>({ yaw: 0, pitch: 0 });
  const [animationTime, setAnimationTime] = useState(0);
  const [autoFloat, setAutoFloat] = useState(true);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [previewId, setPreviewId] = useState<string>();
  const [selectionOverride, setSelectionOverride] = useState<{
    id: string;
    selectedIdAtClick: string | undefined;
  }>();

  const nodeById = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes],
  );

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduceMotion(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const visibleIds = useMemo(() => {
    if (filter === "all") return new Set(nodes.map((node) => node.id));
    if (filter === "path") {
      if (stages.length > 0) {
        const primaryNodes = nodes.filter((node) => node.isPrimaryPath);
        const configuredPath = primaryNodes.length > 0
          ? primaryNodes
          : nodes.filter((node) => node.stageId === "structure");
        const context = connectedContext(new Set(configuredPath.map((node) => node.id)), edges);
        nodes
          .filter((node) => node.typeLabel === "项目")
          .forEach((node) => context.add(node.id));
        return context;
      }
      const configuredPath = nodes.filter((node) => MAIN_PATH_IDS.has(node.id));
      const pathNodes = configuredPath.length > 0
        ? configuredPath
        : nodes.filter((node) => node.type !== "open_loop" && node.type !== "failure");
      return connectedContext(new Set(pathNodes.map((node) => node.id)), edges);
    }
    const matches = filter === "open_loop"
      ? (node: RelationGraphNode) => node.type === "open_loop"
      : (node: RelationGraphNode) => node.type === "decision" || node.type === "failure";
    return connectedContext(new Set(nodes.filter(matches).map((node) => node.id)), edges);
  }, [filter, nodes, edges, stages.length]);

  const visibleNodes = useMemo(
    () => nodes.filter((node) => visibleIds.has(node.id)),
    [nodes, visibleIds],
  );
  const visibleEdges = useMemo(
    () => edges.filter((edge) => visibleIds.has(edge.from) && visibleIds.has(edge.to)),
    [edges, visibleIds],
  );

  const lockedId = selectionOverride && selectionOverride.selectedIdAtClick === selectedId
    ? selectionOverride.id
    : selectedId;
  const lockedVisibleId = lockedId && visibleIds.has(lockedId) ? lockedId : undefined;
  const activeId = previewId && visibleIds.has(previewId) ? previewId : lockedVisibleId;
  const activeNode = activeId ? nodeById.get(activeId) : undefined;
  const activeStage = activeNode?.stageId
    ? stages.find((stage) => stage.id === activeNode.stageId)
    : undefined;
  const neighbours = useMemo(
    () => directNeighbours(activeId, visibleEdges),
    [activeId, visibleEdges],
  );

  const shouldFloat = autoFloat && !reduceMotion;
  useEffect(() => {
    if (!shouldFloat) return;
    let frame = 0;
    let lastPaint = 0;
    const animate = (time: number) => {
      if (time - lastPaint > 32) {
        lastPaint = time;
        setAnimationTime(time / 1000);
      }
      frame = window.requestAnimationFrame(animate);
    };
    frame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frame);
  }, [shouldFloat]);

  const projectedNodes = useMemo(() => {
    const result = new Map<string, ProjectedNode>();
    visibleNodes.forEach((node, index) => {
      result.set(node.id, projectNode(node, camera, animationTime, index, shouldFloat));
    });
    return result;
  }, [visibleNodes, camera, animationTime, shouldFloat]);

  const fitGraph = useCallback(() => {
    if (size.width === 0 || size.height === 0 || visibleNodes.length === 0) return;
    const base = visibleNodes.map((node, index) => projectNode(node, { yaw: 0, pitch: 0 }, 0, index, false));
    const minX = Math.min(...base.map((node) => node.x));
    const maxX = Math.max(...base.map((node) => node.x));
    const minY = Math.min(...base.map((node) => node.y));
    const maxY = Math.max(...base.map((node) => node.y));
    const graphWidth = Math.max(1, maxX - minX);
    const graphHeight = Math.max(1, maxY - minY);
    const nextScale = clamp(
      Math.min(
        Math.max(220, size.width - VIEW_PADDING_X * 2) / graphWidth,
        Math.max(180, size.height - VIEW_PADDING_Y * 2) / graphHeight,
      ),
      MIN_SCALE,
      MAX_SCALE,
    );
    setView({
      scale: nextScale,
      x: size.width / 2 - ((minX + maxX) / 2) * nextScale,
      y: size.height / 2 - ((minY + maxY) / 2) * nextScale,
    });
    setCamera({ yaw: 0, pitch: 0 });
  }, [size, visibleNodes]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const updateSize = () => {
      const bounds = viewport.getBoundingClientRect();
      setSize({ width: Math.round(bounds.width), height: Math.round(bounds.height) });
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(fitGraph);
    return () => window.cancelAnimationFrame(frame);
  }, [filter, size.width, size.height, fitGraph]);

  const zoomAt = useCallback((nextScale: number, anchorX?: number, anchorY?: number) => {
    setView((current) => {
      const scale = clamp(nextScale, MIN_SCALE, MAX_SCALE);
      const x = anchorX ?? size.width / 2;
      const y = anchorY ?? size.height / 2;
      const worldX = (x - current.x) / current.scale;
      const worldY = (y - current.y) / current.scale;
      return {
        scale,
        x: x - worldX * scale,
        y: y - worldY * scale,
      };
    });
  }, [size]);

  const handleWheel = useCallback((event: ReactWheelEvent<HTMLDivElement>) => {
    if (Math.abs(event.deltaY) < 1) return;
    event.preventDefault();
    const bounds = viewportRef.current?.getBoundingClientRect();
    if (!bounds) return;
    zoomAt(
      view.scale * (event.deltaY < 0 ? 1.08 : 0.92),
      event.clientX - bounds.left,
      event.clientY - bounds.top,
    );
  }, [view.scale, zoomAt]);

  const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (reduceMotion) return;
    const bounds = viewportRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const normalizedX = clamp((event.clientX - bounds.left) / bounds.width * 2 - 1, -1, 1);
    const normalizedY = clamp((event.clientY - bounds.top) / bounds.height * 2 - 1, -1, 1);
    pendingCameraRef.current = { yaw: normalizedX * 0.105, pitch: -normalizedY * 0.07 };
    if (cameraFrameRef.current !== null) return;
    cameraFrameRef.current = window.requestAnimationFrame(() => {
      setCamera(pendingCameraRef.current);
      cameraFrameRef.current = null;
    });
  }, [reduceMotion]);

  const resetPreview = useCallback(() => {
    setPreviewId(undefined);
    pendingCameraRef.current = { yaw: 0, pitch: 0 };
    setCamera({ yaw: 0, pitch: 0 });
  }, []);

  useEffect(() => () => {
    if (cameraFrameRef.current !== null) window.cancelAnimationFrame(cameraFrameRef.current);
  }, []);

  const handleKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      zoomAt(view.scale * 1.12);
    } else if (event.key === "-") {
      event.preventDefault();
      zoomAt(view.scale / 1.12);
    } else if (event.key === "0") {
      event.preventDefault();
      fitGraph();
    }
  }, [fitGraph, view.scale, zoomAt]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width === 0 || size.height === 0) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const pixelRatio = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(size.width * pixelRatio);
    canvas.height = Math.round(size.height * pixelRatio);
    canvas.style.width = `${size.width}px`;
    canvas.style.height = `${size.height}px`;
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.clearRect(0, 0, size.width, size.height);
    context.lineCap = "round";
    context.lineJoin = "round";

    const toScreen = (projected: ProjectedNode) => ({
      x: view.x + projected.x * view.scale,
      y: view.y + projected.y * view.scale,
    });

    visibleEdges.forEach((edge) => {
      const fromProjected = projectedNodes.get(edge.from);
      const toProjected = projectedNodes.get(edge.to);
      if (!fromProjected || !toProjected) return;
      const from = toScreen(fromProjected);
      const to = toScreen(toProjected);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const unitX = dx / distance;
      const unitY = dy / distance;
      const start = { x: from.x + unitX * 8, y: from.y + unitY * 8 };
      const end = { x: to.x - unitX * 9, y: to.y - unitY * 9 };
      const normalX = -unitY;
      const normalY = unitX;
      const depthCurve = (toProjected.depth - fromProjected.depth) * 0.045;
      const bend = ((edge.bend ?? 0) + depthCurve) * view.scale;
      const control = {
        x: (start.x + end.x) / 2 + normalX * bend,
        y: (start.y + end.y) / 2 + normalY * bend,
      };
      const isDirect = Boolean(activeId && (edge.from === activeId || edge.to === activeId));
      const isInactive = Boolean(activeId && !isDirect);

      context.save();
      context.globalAlpha = isInactive ? 0.13 : activeId ? 0.95 : 0.42;
      context.strokeStyle = isDirect ? "#e2e2e2" : "#666666";
      context.lineWidth = isDirect ? 1.7 : 1;
      if (isDirect) {
        context.shadowColor = "rgba(255, 255, 255, .18)";
        context.shadowBlur = 3;
      }
      context.beginPath();
      context.moveTo(start.x, start.y);
      context.quadraticCurveTo(control.x, control.y, end.x, end.y);
      context.stroke();

      const tangentX = end.x - control.x;
      const tangentY = end.y - control.y;
      const tangentLength = Math.max(1, Math.hypot(tangentX, tangentY));
      const arrowX = tangentX / tangentLength;
      const arrowY = tangentY / tangentLength;
      context.shadowBlur = 0;
      context.fillStyle = isDirect ? "#eeeeee" : "#666666";
      context.beginPath();
      context.moveTo(end.x, end.y);
      context.lineTo(end.x - arrowX * 7 - arrowY * 3.5, end.y - arrowY * 7 + arrowX * 3.5);
      context.lineTo(end.x - arrowX * 7 + arrowY * 3.5, end.y - arrowY * 7 - arrowX * 3.5);
      context.closePath();
      context.fill();

      if (isDirect) {
        context.globalAlpha = 1;
        context.font = '600 12px "Noto Sans SC", "Microsoft YaHei", sans-serif';
        context.textAlign = "center";
        context.textBaseline = "middle";
        const labelX = control.x;
        const labelY = control.y - 10;
        const labelWidth = context.measureText(edge.label).width + 14;
        context.fillStyle = "rgba(8, 8, 8, .94)";
        context.fillRect(labelX - labelWidth / 2, labelY - 10, labelWidth, 20);
        context.strokeStyle = "#5f5f5f";
        context.lineWidth = 1;
        context.strokeRect(labelX - labelWidth / 2, labelY - 10, labelWidth, 20);
        context.fillStyle = "#eeeeee";
        context.fillText(edge.label, labelX, labelY + 0.5);
      }
      context.restore();
    });
  }, [size, view, visibleEdges, projectedNodes, activeId]);

  const handleNodeSelect = useCallback((id: string) => {
    setSelectionOverride({ id, selectedIdAtClick: selectedId });
    setPreviewId(undefined);
    onSelect(id);
  }, [onSelect, selectedId]);

  const rootClassName = `tp-spatial-graph ${className}`.trim();
  const relationCount = activeId
    ? visibleEdges.filter((edge) => edge.from === activeId || edge.to === activeId).length
    : 0;
  const upstreamRelations = activeId
    ? visibleEdges
      .filter((edge) => edge.to === activeId)
      .map((edge) => ({ edge, node: nodeById.get(edge.from) }))
      .filter((relation): relation is { edge: RelationGraphEdge; node: RelationGraphNode } => Boolean(relation.node))
    : [];
  const downstreamRelations = activeId
    ? visibleEdges
      .filter((edge) => edge.from === activeId)
      .map((edge) => ({ edge, node: nodeById.get(edge.to) }))
      .filter((relation): relation is { edge: RelationGraphEdge; node: RelationGraphNode } => Boolean(relation.node))
    : [];
  const filterOptions = stages.length > 0
    ? [
        { id: "all" as const, label: "全部" },
        { id: "path" as const, label: "当前工作" },
        { id: "decision_failure" as const, label: "方向与问题" },
        { id: "open_loop" as const, label: "下一步" },
      ]
    : FILTERS;

  return (
    <section className={rootClassName} aria-label={ariaLabel}>
      <style>{RELATION_GRAPH_STYLES}</style>

      <header className="tp-space-header">
        <div className="tp-space-title">
          <span className="tp-space-kicker">{stages.length > 0 ? "项目脉络 01—04" : "RELATION MAP"}</span>
          <strong>{stages.length > 0 ? "项目流程图" : "项目空间图"}</strong>
          <small>{visibleNodes.length} 个节点 · {visibleEdges.length} 条关系</small>
        </div>
        <div className="tp-space-filters" role="group" aria-label="筛选项目节点">
          {filterOptions.map((item) => (
            <button
              key={item.id}
              type="button"
              className={filter === item.id ? "is-active" : ""}
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="tp-space-controls" role="group" aria-label="空间图显示控制">
          <button
            type="button"
            aria-pressed={shouldFloat}
            disabled={reduceMotion}
            title={reduceMotion ? "系统已开启减少动态效果" : "切换节点自动漂浮"}
            onClick={() => setAutoFloat((current) => !current)}
          >
            漂浮
          </button>
          <button type="button" aria-label="缩小项目空间图" onClick={() => zoomAt(view.scale / 1.14)}>−</button>
          <span aria-live="polite">{Math.round(view.scale * 100)}%</span>
          <button type="button" aria-label="放大项目空间图" onClick={() => zoomAt(view.scale * 1.14)}>＋</button>
          <button type="button" aria-label="显示全部节点" onClick={fitGraph}>全景</button>
        </div>
      </header>

      <div className="tp-space-body">
        <div
          ref={viewportRef}
          className="tp-space-viewport"
          tabIndex={0}
          aria-label="可交互项目空间图。移动鼠标改变视角，滚轮缩放，按加号或减号缩放，按 0 适配。"
          onWheel={handleWheel}
          onPointerMove={handlePointerMove}
          onPointerLeave={resetPreview}
          onKeyDown={handleKeyDown}
        >
          {stages.length > 0 && (
            <div className="tp-space-stage-guides" aria-hidden="true">
              {stages.map((stage) => (
                <div className="tp-space-stage-guide" key={stage.id}>
                  <span>{stage.index}</span>
                  <strong>{stage.label}</strong>
                  <small>{stage.description}</small>
                </div>
              ))}
            </div>
          )}
          <canvas ref={canvasRef} className="tp-space-canvas" aria-hidden="true" />
          <div className="tp-space-stars">
            {visibleNodes.map((node, index) => {
              const projected = projectedNodes.get(node.id);
              if (!projected) return null;
              const nodeStage = node.stageId
                ? stages.find((stage) => stage.id === node.stageId)
                : undefined;
              const isActive = node.id === activeId;
              const isLocked = node.id === lockedVisibleId;
              const isNeighbour = neighbours.has(node.id);
              const isDimmed = Boolean(activeId && !isActive && !isNeighbour);
              const typeLabel = displayTypeLabel(node);
              const statusLabel = displayStatusLabel(node);
              const style = {
                left: `${view.x + projected.x * view.scale}px`,
                top: `${view.y + projected.y * view.scale}px`,
                zIndex: Math.round(240 - projected.depth),
                "--node-color": TYPE_COLORS[node.type],
                "--depth-scale": projected.depthScale.toFixed(3),
                "--node-order": index,
              } as CSSProperties;
              return (
                <button
                  key={node.id}
                  type="button"
                  className={`tp-space-node tp-space-node--${node.type} tp-space-node--status-${node.status}${isActive ? " is-active" : ""}${isLocked ? " is-locked" : ""}${isNeighbour ? " is-neighbour" : ""}${isDimmed ? " is-dimmed" : ""}`}
                  style={style}
                  aria-pressed={isLocked}
                  aria-label={`${nodeStage ? `${nodeStage.index} ${nodeStage.label}。` : ""}${typeLabel}：${node.label}。${node.detail}。状态：${statusLabel}`}
                  onMouseEnter={() => setPreviewId(node.id)}
                  onFocus={() => setPreviewId(node.id)}
                  onBlur={() => setPreviewId(undefined)}
                  onClick={() => handleNodeSelect(node.id)}
                >
                  <span className="tp-space-hit" aria-hidden="true">
                    <span className="tp-space-orbit" />
                    <span className="tp-space-dot" />
                  </span>
                  <span className={`tp-space-label tp-space-label--${node.labelPosition ?? "right"}`}>
                    <strong>{node.label}</strong>
                    {isActive && <small>{typeLabel} · {statusLabel}</small>}
                  </span>
                </button>
              );
            })}
          </div>

        </div>

        <aside className="tp-space-inspector" aria-live="polite" aria-atomic="true">
          {activeNode ? (
            <>
              <div className="tp-space-inspector-meta">
                {activeStage && <span className="tp-space-stage-chip">{activeStage.index} · {activeStage.label}</span>}
                <span className={`tp-space-type tp-space-type--${activeNode.type}`}>{displayTypeLabel(activeNode)}</span>
                <span className={`tp-space-status tp-space-status--${activeNode.status}`}>{displayStatusLabel(activeNode)}</span>
              </div>
              <div className="tp-space-inspector-heading">
                <span>{previewId ? "预览" : "已固定"}</span>
                <h3>{activeNode.label}</h3>
                <p>{activeNode.detail}</p>
              </div>
              <p className="tp-space-description">{activeNode.description ?? activeNode.detail}</p>
              {activeStage && (
                <section className="tp-space-flow-context">
                  <span>{stages.length > 0 ? "图中位置" : "流程位置"}</span>
                  <p>{activeStage.description}</p>
                  <div>
                    <small>{stages.length > 0 ? "依据来自" : "上游"}</small>
                    <b>{upstreamRelations.length > 0
                      ? upstreamRelations.map(({ edge, node }) => `${node.label}${edge.label ? `（${edge.label}）` : ""}`).join("、")
                      : stages.length > 0 ? "项目入口" : "流程起点"}</b>
                  </div>
                  <div>
                    <small>{stages.length > 0 ? "明确关联" : "下游"}</small>
                    <b>{downstreamRelations.length > 0
                      ? downstreamRelations.map(({ edge, node }) => `${node.label}${edge.label ? `（${edge.label}）` : ""}`).join("、")
                      : stages.length > 0 ? "暂无可证明的下游关系" : "流程终点"}</b>
                  </div>
                </section>
              )}
              <section className="tp-space-evidence">
                <div className="tp-space-section-title">
                  <span>证据</span>
                  <small>{activeNode.evidence?.length ?? 0} 项</small>
                </div>
                {(activeNode.evidence ?? ["项目关系快照"]).map((item) => (
                  <div className="tp-space-evidence-row" key={item}><i />{item}</div>
                ))}
              </section>
              <section className="tp-space-next">
                <span>下一步</span>
                <p>{activeNode.nextAction ?? "沿高亮关系检查它的直接上游与下游。"}</p>
              </section>
              <div className="tp-space-related">
                <span>直接关系</span>
                <strong>{relationCount}</strong>
                <small>条</small>
              </div>
            </>
          ) : (
            <div className="tp-space-inspector-empty">
              <span>01</span>
              <h3>选择节点</h3>
              <p>悬停预览，点击固定。</p>
            </div>
          )}
        </aside>
      </div>

      <footer className="tp-space-footer">
        <div className="tp-space-legend" aria-label="节点类型图例">
          {stages.length > 0 ? (
            <>
              <span><i className="tp-space-legend-dot tp-space-legend-dot--evidence" />项目与来源</span>
              <span><i className="tp-space-legend-dot tp-space-legend-dot--module" />项目模块</span>
              <span><i className="tp-space-legend-dot tp-space-legend-dot--decision" />方向与停止</span>
              <span><i className="tp-space-legend-dot tp-space-legend-dot--failure" />已知问题</span>
              <span><i className="tp-space-legend-dot tp-space-legend-dot--open_loop" />下一步</span>
            </>
          ) : (Object.keys(TYPE_LABELS) as RelationGraphNodeType[]).map((type) => (
            <span key={type}><i className={`tp-space-legend-dot tp-space-legend-dot--${type}`} />{TYPE_LABELS[type]}</span>
          ))}
          {stages.length > 0 && <span className="tp-space-flow-legend"><i>01</i> 左至右阅读 <b>04</b></span>}
        </div>
        <p className="tp-space-hint">悬停预览 · 点击回溯来源 · 仅“同源记录顺序”表示先后，连线不自动代表因果</p>
      </footer>
    </section>
  );
}

const RELATION_GRAPH_STYLES = `
  .tp-spatial-graph {
    width: 100%;
    height: 100%;
    min-height: 598px;
    display: grid;
    grid-template-rows: 70px minmax(488px, 1fr) 38px;
    overflow: hidden;
    border: 1px solid #303030;
    border-radius: 6px;
    background: #090909;
    color: #eeeeee;
    box-shadow: none;
  }
  .tp-space-header {
    min-height: 70px;
    padding: 11px 14px 11px 18px;
    display: flex;
    align-items: center;
    gap: 18px;
    border-bottom: 1px solid #303030;
    background: rgba(12, 12, 12, .98);
  }
  .tp-space-title {
    min-width: 178px;
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: baseline;
    column-gap: 9px;
  }
  .tp-space-title .tp-space-kicker {
    grid-column: 1 / -1;
    margin-bottom: 3px;
    color: #a0a0a0;
    font-size: 12px;
    font-weight: 750;
    letter-spacing: .01em;
  }
  .tp-space-title strong { font-size: 15px; letter-spacing: -.02em; }
  .tp-space-title small { color: #909090; font-size: 12px; }
  .tp-space-filters {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px;
    border: 1px solid #383838;
    border-radius: 3px;
    background: #131313;
  }
  .tp-space-filters button,
  .tp-space-controls button {
    min-height: 32px;
    border: 1px solid transparent;
    border-radius: 2px;
    background: transparent;
    color: #aaaaaa;
    font-family: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
  }
  .tp-space-filters button { padding: 0 12px; }
  .tp-space-filters button:hover,
  .tp-space-filters button.is-active {
    border-color: #d0d0d0;
    background: #dedede;
    color: #090909;
    box-shadow: none;
  }
  .tp-space-controls {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .tp-space-controls button { min-width: 32px; padding: 0 9px; }
  .tp-space-controls button:hover { border-color: #5e5e5e; background: #202020; color: #f0f0f0; }
  .tp-space-controls button[aria-pressed="true"] { border-bottom-color: #e0e0e0; color: #f0f0f0; }
  .tp-space-controls button:disabled { cursor: not-allowed; opacity: .48; }
  .tp-space-controls span {
    width: 44px;
    color: #999999;
    text-align: center;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .tp-space-header button:focus-visible,
  .tp-space-node:focus-visible {
    outline: 2px solid rgba(255, 255, 255, .72);
    outline-offset: 2px;
  }
  .tp-space-body {
    height: 100%;
    min-height: 488px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 286px;
    overflow: hidden;
  }
  .tp-space-viewport {
    position: relative;
    min-width: 0;
    height: 100%;
    min-height: 488px;
    overflow: hidden;
    isolation: isolate;
    outline: none;
    background:
      radial-gradient(circle at 43% 42%, rgba(255, 255, 255, .055), transparent 28%),
      radial-gradient(circle at 72% 18%, rgba(255, 255, 255, .03), transparent 24%),
      radial-gradient(circle at 24% 78%, rgba(255, 255, 255, .025), transparent 25%),
      #0c0c0c;
  }
  .tp-space-viewport::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    opacity: .38;
    background-image:
      radial-gradient(circle, rgba(255,255,255,.46) 0 .7px, transparent 1.2px),
      radial-gradient(circle, rgba(255,255,255,.2) 0 .6px, transparent 1.1px);
    background-position: 0 0, 31px 43px;
    background-size: 91px 91px, 127px 127px;
  }
  .tp-space-viewport:focus-visible { box-shadow: inset 0 0 0 2px rgba(255, 255, 255, .42); }
  .tp-space-stage-guides,
  .tp-space-canvas,
  .tp-space-stars { position: absolute; inset: 0; }
  .tp-space-stage-guides {
    bottom: auto;
    z-index: 4;
    height: 62px;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    border-bottom: 1px solid rgba(255, 255, 255, .075);
    background: linear-gradient(180deg, rgba(10, 10, 10, .96), rgba(10, 10, 10, .78) 72%, transparent);
    pointer-events: none;
  }
  .tp-space-stage-guide {
    position: relative;
    min-width: 0;
    padding: 9px 14px 0;
  }
  .tp-space-stage-guide:not(:last-child)::after {
    content: "";
    position: absolute;
    top: 25px;
    right: -8px;
    width: 16px;
    height: 1px;
    background: linear-gradient(90deg, rgba(255, 255, 255, .08), rgba(255, 255, 255, .3));
  }
  .tp-space-stage-guide > span,
  .tp-space-stage-guide > strong,
  .tp-space-stage-guide > small { display: block; }
  .tp-space-stage-guide > span {
    color: #777777;
    font: 650 10px/1.2 "Cascadia Mono", "SFMono-Regular", Consolas, monospace;
    letter-spacing: .08em;
  }
  .tp-space-stage-guide > strong {
    margin-top: 2px;
    color: #bdbdbd;
    font-size: 11px;
    font-weight: 720;
    letter-spacing: .02em;
  }
  .tp-space-stage-guide > small {
    margin-top: 1px;
    overflow: hidden;
    color: #686868;
    font-size: 10px;
    line-height: 1.35;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tp-space-canvas { z-index: 2; pointer-events: none; }
  .tp-space-stars { z-index: 3; pointer-events: none; }
  .tp-space-node {
    position: absolute;
    width: 34px;
    height: 34px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: #f5f5f5;
    transform: translate(-50%, -50%);
    cursor: pointer;
    pointer-events: auto;
    transition: opacity .2s ease;
  }
  .tp-space-hit {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    border-radius: inherit;
  }
  .tp-space-dot {
    position: relative;
    z-index: 2;
    width: 9px;
    height: 9px;
    border: 1px solid rgba(255, 255, 255, .78);
    border-radius: 50%;
    background: var(--node-color);
    box-shadow: 0 0 4px color-mix(in srgb, var(--node-color) 42%, transparent);
    transform: scale(var(--depth-scale));
    transition: transform .2s ease, box-shadow .2s ease;
  }
  .tp-space-orbit {
    position: absolute;
    z-index: 1;
    width: 23px;
    height: 23px;
    border: 1px solid color-mix(in srgb, var(--node-color) 48%, transparent);
    border-radius: 50%;
    opacity: .24;
    transform: scale(var(--depth-scale));
    transition: opacity .2s ease, transform .2s ease;
  }
  .tp-space-node:hover .tp-space-dot,
  .tp-space-node:focus-visible .tp-space-dot,
  .tp-space-node.is-active .tp-space-dot {
    transform: scale(calc(var(--depth-scale) * 1.42));
    box-shadow: 0 0 7px color-mix(in srgb, var(--node-color) 58%, transparent);
  }
  .tp-space-node.is-active .tp-space-orbit,
  .tp-space-node.is-locked .tp-space-orbit {
    opacity: .86;
    transform: scale(calc(var(--depth-scale) * 1.34));
  }
  .tp-space-node.is-locked .tp-space-orbit { border-style: dashed; }
  .tp-space-node.is-neighbour .tp-space-orbit { opacity: .5; }
  .tp-space-node--decision .tp-space-dot { border-width: 2px; border-radius: 2px; background: #f5f5f5; }
  .tp-space-node--decision .tp-space-orbit { border-style: double; border-width: 3px; }
  .tp-space-node--failure .tp-space-dot { background: #555555; border-color: #b8b8b8; }
  .tp-space-node--failure .tp-space-orbit { border-style: dashed; }
  .tp-space-node--open_loop .tp-space-dot { background: #0c0c0c; border-width: 2px; border-color: #c8c8c8; }
  .tp-space-node--open_loop .tp-space-orbit { border-style: dotted; }
  .tp-space-node--evidence .tp-space-dot { width: 7px; height: 7px; background: #a8a8a8; }
  .tp-space-node--evidence .tp-space-orbit { border-style: double; border-width: 3px; }
  .tp-space-node--status-active .tp-space-dot { outline: 1px solid #d8d8d8; outline-offset: 2px; }
  .tp-space-node--status-pending .tp-space-orbit { border-style: dotted; }
  .tp-space-node--status-blocked .tp-space-orbit { border-style: dashed; opacity: .5; }
  .tp-space-node--status-superseded { opacity: .5; }
  .tp-space-node.is-dimmed { opacity: .22; }
  .tp-space-node.is-dimmed:hover,
  .tp-space-node.is-dimmed:focus-visible { opacity: 1; }
  .tp-space-label {
    position: absolute;
    width: max-content;
    max-width: 124px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    pointer-events: none;
    filter: drop-shadow(0 1px 2px rgba(0, 0, 0, .8));
  }
  .tp-space-label strong {
    color: #eeeeee;
    font-size: 12px;
    font-weight: 650;
    line-height: 1.35;
    letter-spacing: .01em;
    white-space: nowrap;
  }
  .tp-space-label small {
    color: #b8b8b8;
    font-size: 12px;
    font-weight: 550;
    line-height: 1.25;
    white-space: nowrap;
  }
  .tp-space-label--right { left: 29px; top: 7px; align-items: flex-start; text-align: left; }
  .tp-space-label--left { right: 29px; top: 7px; align-items: flex-end; text-align: right; }
  .tp-space-label--above { left: 50%; bottom: 28px; align-items: center; text-align: center; transform: translateX(-50%); }
  .tp-space-label--below { left: 50%; top: 28px; align-items: center; text-align: center; transform: translateX(-50%); }
  .tp-space-node.is-dimmed .tp-space-label { opacity: .45; }
  .tp-space-node.is-active .tp-space-label strong { color: #ffffff; font-weight: 780; }
  .tp-space-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 12px;
    color: #aaaaaa;
    font-size: 12px;
    pointer-events: none;
  }
  .tp-space-legend span { display: inline-flex; align-items: center; gap: 5px; }
  .tp-space-legend-dot { width: 7px; height: 7px; border: 1px solid #c0c0c0; border-radius: 50%; background: #a8a8a8; }
  .tp-space-legend-dot--decision { border-width: 2px; border-radius: 1px; background: #f5f5f5; }
  .tp-space-legend-dot--failure { border-style: dashed; background: #555555; }
  .tp-space-legend-dot--open_loop { border-width: 2px; border-style: dotted; background: transparent; }
  .tp-space-legend-dot--evidence { width: 6px; height: 6px; border-style: double; border-width: 2px; background: #a8a8a8; }
  .tp-space-flow-legend {
    margin-left: 2px;
    padding-left: 12px;
    border-left: 1px solid #3a3a3a;
  }
  .tp-space-flow-legend i,
  .tp-space-flow-legend b {
    color: #d8d8d8;
    font: 650 10px/1 "Cascadia Mono", "SFMono-Regular", Consolas, monospace;
    font-style: normal;
  }
  .tp-space-hint {
    margin: 0;
    color: #858585;
    font-size: 12px;
    pointer-events: none;
  }
  .tp-space-inspector {
    min-width: 0;
    min-height: 0;
    padding: 22px 20px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    border-left: 1px solid #303030;
    background: #0d0d0d;
  }
  .tp-space-footer {
    min-height: 38px;
    padding: 7px 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    border-top: 1px solid #303030;
    background: #090909;
  }
  .tp-space-inspector-meta { display: flex; align-items: center; gap: 7px; }
  .tp-space-type,
  .tp-space-status,
  .tp-space-stage-chip {
    min-height: 24px;
    padding: 0 8px;
    display: inline-flex;
    align-items: center;
    border: 1px solid #555555;
    border-radius: 2px;
    color: #b8b8b8;
    font-size: 12px;
    font-weight: 700;
  }
  .tp-space-stage-chip {
    border-color: #707070;
    background: #171717;
    color: #dedede;
    font-variant-numeric: tabular-nums;
  }
  .tp-space-type--module { border-color: #888888; color: #d0d0d0; }
  .tp-space-type--decision { border-style: double; border-width: 3px; border-color: #d8d8d8; color: #f2f2f2; }
  .tp-space-type--failure { border-style: dashed; border-color: #777777; color: #aaaaaa; }
  .tp-space-type--open_loop { border-style: dotted; border-color: #a0a0a0; color: #cccccc; }
  .tp-space-type--evidence { border-left-width: 3px; border-color: #9a9a9a; color: #d0d0d0; }
  .tp-space-status--verified { border-color: #a8a8a8; background: rgba(255, 255, 255, .08); color: #e0e0e0; }
  .tp-space-status--active { border-style: double; border-width: 3px; border-color: #c8c8c8; color: #eeeeee; }
  .tp-space-status--pending { border-style: dotted; color: #b0b0b0; }
  .tp-space-status--blocked { border-style: dashed; background: rgba(255, 255, 255, .045); color: #c8c8c8; }
  .tp-space-status--superseded { color: #888888; text-decoration: line-through; opacity: .7; }
  .tp-space-inspector-heading { margin-top: 22px; }
  .tp-space-inspector-heading > span,
  .tp-space-section-title span,
  .tp-space-next > span {
    color: #999999;
    font-size: 12px;
    font-weight: 750;
    letter-spacing: .01em;
  }
  .tp-space-inspector-heading h3 {
    margin: 5px 0 4px;
    color: #eeeeee;
    font-size: 22px;
    line-height: 1.25;
    letter-spacing: -.035em;
  }
  .tp-space-inspector-heading p {
    margin: 0;
    color: #b0b0b0;
    font-size: 13px;
    line-height: 1.5;
  }
  .tp-space-description {
    margin: 17px 0 0;
    padding-bottom: 18px;
    border-bottom: 1px solid #303030;
    color: #c8c8c8;
    font-size: 13px;
    line-height: 1.75;
  }
  .tp-space-flow-context {
    margin-top: 16px;
    padding: 12px 13px;
    border: 1px solid #303030;
    background: #111111;
  }
  .tp-space-flow-context > span {
    color: #a8a8a8;
    font-size: 12px;
    font-weight: 750;
  }
  .tp-space-flow-context > p {
    margin: 5px 0 10px;
    color: #888888;
    font-size: 11px;
    line-height: 1.5;
  }
  .tp-space-flow-context > div {
    padding: 7px 0;
    display: grid;
    grid-template-columns: 38px minmax(0, 1fr);
    gap: 8px;
    border-top: 1px solid #292929;
  }
  .tp-space-flow-context small {
    color: #747474;
    font-size: 11px;
  }
  .tp-space-flow-context b {
    color: #c8c8c8;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.45;
  }
  .tp-space-evidence { margin-top: 17px; }
  .tp-space-section-title { display: flex; align-items: center; justify-content: space-between; }
  .tp-space-section-title small { color: #888888; font-size: 12px; }
  .tp-space-evidence-row {
    margin-top: 9px;
    display: grid;
    grid-template-columns: 6px minmax(0, 1fr);
    align-items: start;
    gap: 8px;
    color: #b8b8b8;
    font-size: 12px;
    line-height: 1.5;
  }
  .tp-space-evidence-row i { width: 4px; height: 4px; margin-top: 7px; border-radius: 0; background: #b8b8b8; }
  .tp-space-next {
    margin-top: 18px;
    padding: 13px 14px;
    border-left: 2px solid #888888;
    border-radius: 2px;
    background: #171717;
  }
  .tp-space-next p { margin: 5px 0 0; color: #c8c8c8; font-size: 12px; line-height: 1.6; }
  .tp-space-related {
    margin-top: 16px;
    display: flex;
    align-items: baseline;
    gap: 6px;
    color: #929292;
    font-size: 12px;
  }
  .tp-space-related strong { margin-left: auto; color: #eeeeee; font-size: 18px; }
  .tp-space-related small { color: #929292; font-size: 12px; }
  .tp-space-preview-note { margin: 14px 0 0; color: #858585; font-size: 12px; line-height: 1.55; }
  .tp-space-inspector-empty { margin-top: 28px; }
  .tp-space-inspector-empty > span { color: #858585; font-size: 12px; font-variant-numeric: tabular-nums; }
  .tp-space-inspector-empty h3 { margin: 10px 0 7px; font-size: 20px; }
  .tp-space-inspector-empty p { margin: 0; color: #aaaaaa; font-size: 13px; line-height: 1.7; }
  @media (max-width: 1220px) {
    .tp-space-title small { display: none; }
    .tp-space-title { min-width: 132px; grid-template-columns: 1fr; }
    .tp-space-filters button { padding: 0 9px; }
    .tp-space-body { grid-template-columns: minmax(0, 1fr) 260px; }
  }
  @media (max-width: 980px) {
    .tp-spatial-graph { height: auto; min-height: 0; grid-template-rows: auto auto auto; }
    .tp-space-header { align-items: flex-start; flex-wrap: wrap; }
    .tp-space-title { margin-right: auto; }
    .tp-space-filters { order: 3; width: 100%; overflow-x: auto; }
    .tp-space-controls { margin-left: 0; }
    .tp-space-body { height: auto; grid-template-columns: 1fr; overflow: visible; }
    .tp-space-viewport { min-height: 520px; }
    .tp-space-inspector { overflow: visible; border-top: 1px solid #303030; border-left: 0; }
    .tp-space-footer { align-items: flex-start; flex-direction: column; gap: 6px; }
  }
  @media (max-width: 640px) {
    .tp-spatial-graph { border-radius: 4px; }
    .tp-space-header { padding: 11px; }
    .tp-space-controls button:first-child { display: none; }
    .tp-space-viewport { min-height: 430px; }
    .tp-space-stage-guide { padding-inline: 8px; }
    .tp-space-stage-guide > small { display: none; }
    .tp-space-legend { max-width: 250px; }
    .tp-space-hint { display: none; }
  }
  @media (prefers-reduced-motion: reduce) {
    .tp-space-node,
    .tp-space-dot,
    .tp-space-orbit { transition: none; }
  }
`;
