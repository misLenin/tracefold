"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Arrow, CheckMark } from "../../../components/ui/TracefoldUI";
import {
  analyzeConversationSources,
  type ImportAnalysisOptions,
} from "../../../lib/tracepilot/conversation-parser";
import {
  buildLlmEnrichmentPayload,
  isAiProjectOverview,
} from "../../../lib/tracepilot/llm-contract";
import {
  CONVERSATION_UPLOAD_LIMITS,
  LOCAL_IMPORT_LIMITS,
  readConversationUploadSources,
  readDirectorySources,
  scanDirectoryFileList,
  scanDirectoryHandle,
  type DirectoryScanProgress,
  type DirectoryScanResult,
  type LocalDirectoryHandle,
} from "../../../lib/tracepilot/local-directory-import";
import type {
  AnalysisStage,
  ImportedProjectAnalysis,
  ImportFindingKind,
  ImportMode,
} from "../../../lib/tracepilot/domain";
import { exclusions, projectFixture, sources } from "../../../lib/tracepilot/fixture";
import { AppChrome } from "../AppChrome";
import { isImportedAnalysis, useDemoSession } from "../demo/DemoSessionProvider";
import { ProjectStarfield } from "./ProjectStarfield";

type ImportPhase = "idle" | "scanning" | "indexed" | "reading" | "parsing" | "ready" | "demo" | "error";

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: "read";
  }) => Promise<LocalDirectoryHandle>;
}

type AutoScanState =
  | "idle"
  | "confirm"
  | "discovering"
  | "discovered"
  | "analyzing"
  | "local-only"
  | "error";

interface LocalProjectCandidate {
  projectId: string;
  title: string;
  sources: string[];
  sessionCount: number;
  latestAt: string;
}

interface LocalProjectDiscovery {
  scanId: string;
  projects: LocalProjectCandidate[];
  partial: boolean;
  warnings: string[];
}

const COMPANION_ORIGIN = "http://127.0.0.1:8765";
const COMPANION_UNAVAILABLE = "未连接本机扫描服务。请在项目目录运行 npm run dev 后重试。";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isLoopbackHostname(hostname: string) {
  return new Set(["localhost", "127.0.0.1", "[::1]", "::1"]).has(hostname.toLowerCase());
}

function normalizeLocalSources(value: unknown) {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[,/+|]/u)
      : [];
  return [...new Set(raw.map((item) => {
    const source = String(item).trim().toLowerCase();
    if (source.includes("claude")) return "Claude Code";
    if (source.includes("codex")) return "Codex";
    return String(item).trim();
  }).filter(Boolean))];
}

function parseLocalProjectDiscovery(value: unknown): LocalProjectDiscovery | null {
  if (!isRecord(value)) return null;
  const payload = isRecord(value.discovery)
    ? value.discovery
    : isRecord(value.result)
      ? value.result
      : value;
  const scanId = payload.scanId;
  if (typeof scanId !== "string" || !Array.isArray(payload.projects)) return null;
  const projects = payload.projects.flatMap((item) => {
    if (!isRecord(item)) return [];
    const projectId = item.projectId ?? item.id;
    const title = item.title ?? item.name;
    const sessionCount = item.sessionCount ?? item.sessions;
    const latestAt = item.latestAt ?? item.lastActivityAt ?? item.updatedAt ?? item.lastModified;
    if (
      typeof projectId !== "string"
      || typeof title !== "string"
      || typeof sessionCount !== "number"
      || typeof latestAt !== "string"
    ) return [];
    return [{
      projectId,
      title,
      sources: normalizeLocalSources(item.sources ?? item.source),
      sessionCount,
      latestAt,
    }];
  });
  return {
    scanId,
    projects,
    partial: payload.partial === true,
    warnings: Array.isArray(payload.warnings)
      ? payload.warnings.filter((item): item is string => typeof item === "string").slice(0, 3)
      : [],
  };
}

function parseImportedAnalysis(value: unknown): ImportedProjectAnalysis | null {
  if (!isRecord(value)) return null;
  const candidate = isRecord(value.analysis)
    ? value.analysis
    : isRecord(value.result)
      ? value.result
      : value;
  return isImportedAnalysis(candidate) ? candidate : null;
}

function formatLatestActivity(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "时间未知";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

const demoStageCopy: Array<{ id: Exclude<AnalysisStage, "idle" | "review_ready">; label: string; detail: string }> = [
  { id: "reading", label: "读取来源", detail: "建立文件与消息索引" },
  { id: "reconstructing", label: "重建结构", detail: "识别主题与项目模块" },
  { id: "detecting", label: "抽取节点", detail: "标记决定、错误与未闭环" },
  { id: "validating", label: "生成地图", detail: "建立关系并保留来源" },
];

const importedStageCopy: typeof demoStageCopy = [
  { id: "reading", label: "整理线索", detail: "合并重复表达" },
  { id: "reconstructing", label: "恢复项目状态", detail: "整理当前方向、下一步与项目经验" },
  { id: "detecting", label: "校验来源", detail: "保留摘录与文件位置" },
  { id: "validating", label: "生成概览", detail: "写入当前会话项目状态" },
];

const findingLabels: Record<ImportFindingKind, string> = {
  decision: "当前方向",
  open_loop: "下一步",
  abandoned: "已停止方向",
  error: "已知问题",
};

const supportedFilePattern = /\.(?:md|txt|json|jsonl|csv|html)$/iu;
const maximumPasteBytes = 8 * 1024 * 1024;

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

export function ImportFlow() {
  const params = useSearchParams();
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const directoryInput = useRef<HTMLInputElement>(null);
  const fallbackDirectoryMode = useRef<ImportMode>("conversation");
  const importRun = useRef(0);
  const companionRequest = useRef<AbortController | null>(null);
  const {
    state,
    toggleSource,
    confirmScope,
    setAnalysisStage,
    setImportAnalysis,
  } = useDemoSession();
  const [processing, setProcessing] = useState(false);
  const [consent, setConsent] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [uploadNote, setUploadNote] = useState("");
  const [importError, setImportError] = useState("");
  const [importPhase, setImportPhase] = useState<ImportPhase>("idle");
  const [engaged, setEngaged] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [expandedSource, setExpandedSource] = useState<ImportMode | null>(null);
  const [pendingDirectoryScan, setPendingDirectoryScan] = useState<DirectoryScanResult | null>(null);
  const [scanProgress, setScanProgress] = useState<DirectoryScanProgress | null>(null);
  const [autoScanState, setAutoScanState] = useState<AutoScanState>("idle");
  const [autoScanConfirmed, setAutoScanConfirmed] = useState(false);
  const [localDiscovery, setLocalDiscovery] = useState<LocalProjectDiscovery | null>(null);
  const [selectedLocalProjectId, setSelectedLocalProjectId] = useState<string | null>(null);
  const [useAi, setUseAi] = useState(false);
  const step = params.get("step") === "scope" ? "scope" : "import";
  const analysis = state.importedAnalysis;
  const selected = sources.filter((source) => state.selectedSourceIds.includes(source.id));
  const selectedFiles = selected.reduce((total, source) => total + source.files, 0);

  useEffect(() => () => {
    importRun.current += 1;
    companionRequest.current?.abort();
  }, []);

  function openScope() {
    router.push("/projects/new?step=scope");
  }

  async function enrichWithAi(result: ImportedProjectAnalysis) {
    const response = await fetch("/api/tracefold/enrich", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildLlmEnrichmentPayload(result)),
    });
    if (!response.ok) throw new Error("AI 深度整理暂不可用");
    const value = await response.json() as { overview?: unknown };
    if (!isAiProjectOverview(value.overview)) throw new Error("AI 返回了无法识别的项目概览");
    return { ...result, aiOverview: value.overview };
  }

  async function analyzeInputs(
    inputs: Array<{ name: string; size: number; type?: string; text: string; analysisKind?: "conversation" | "document" | "artifact" }>,
    runId = ++importRun.current,
    options: ImportAnalysisOptions = {},
  ) {
    if (runId !== importRun.current) return;
    setUseAi(false);
    setEngaged(true);
    setImportError("");
    setImportAnalysis(null);
    setImportPhase("parsing");
    await new Promise((resolve) => window.setTimeout(resolve, 30));
    if (runId !== importRun.current) return;
    try {
      const result = analyzeConversationSources(inputs, options);
      if (runId !== importRun.current) return;
      setImportAnalysis(result);
      setPendingDirectoryScan(null);
      setScanProgress(null);
      setUploadNote("");
      setImportPhase("ready");
    } catch (error) {
      if (runId !== importRun.current) return;
      setImportError(error instanceof Error ? error.message : "无法解析这些文件");
      setImportPhase("error");
    }
  }

  async function analyzeFiles(fileList: FileList | File[]) {
    companionRequest.current?.abort();
    setAutoScanState("idle");
    setLocalDiscovery(null);
    setSelectedLocalProjectId(null);
    const runId = ++importRun.current;
    setPendingDirectoryScan(null);
    setScanProgress(null);
    const files = Array.from(fileList).filter((file) => supportedFilePattern.test(file.name));
    if (files.length === 0) {
      setEngaged(true);
      setImportAnalysis(null);
      setImportError("请选择 Markdown、TXT、JSON、JSONL、CSV 或 HTML 文件");
      setImportPhase("error");
      return;
    }

    setEngaged(true);
    setImportError("");
    setImportAnalysis(null);
    setImportPhase("reading");
    setUploadNote(`正在读取 ${files.length} 个文件；大型 Codex JSONL 自动读取最近 ${formatBytes(CONVERSATION_UPLOAD_LIMITS.jsonlBytes)}`);
    try {
      const prepared = await readConversationUploadSources(files, () => runId === importRun.current);
      if (runId !== importRun.current) return;
      setUploadNote(`已读取 ${formatBytes(prepared.totalReadBytes)}，正在解析`);
      await analyzeInputs(prepared.inputs, runId, {
        mode: "conversation",
        truncatedFiles: prepared.truncatedFiles,
        warnings: prepared.warnings,
      });
    } catch (error) {
      if (runId !== importRun.current) return;
      setImportError(error instanceof Error ? error.message : "文件读取失败，请重新选择");
      setImportPhase("error");
    }
  }

  function analyzePaste() {
    const text = pasteText.trim();
    if (text.length < 8) return;
    companionRequest.current?.abort();
    setAutoScanState("idle");
    setLocalDiscovery(null);
    setSelectedLocalProjectId(null);
    const runId = ++importRun.current;
    if (/^(?:[a-z]:\\|\/Users\/|\/home\/)/iu.test(text)) {
      setEngaged(true);
      setImportAnalysis(null);
      setImportError("托管网页不能直接读取本地路径，请使用“选择文件”");
      setImportPhase("error");
      return;
    }
    const bytes = new TextEncoder().encode(text).byteLength;
    if (bytes > maximumPasteBytes) {
      setEngaged(true);
      setImportAnalysis(null);
      setImportError("粘贴文本请控制在 8 MiB 以内；更大的记录请改用文件或目录导入");
      setImportPhase("error");
      return;
    }
    void analyzeInputs([{ name: "粘贴对话.txt", size: bytes, type: "text/plain", text, analysisKind: "conversation" }], runId, { mode: "conversation" });
  }

  function handleAutoScanEntry() {
    if (autoScanState === "discovered" && localDiscovery) {
      setExpandedSource((current) => current === "conversation" ? null : "conversation");
      return;
    }
    setExpandedSource("conversation");
    setImportError("");
    if (!isLoopbackHostname(window.location.hostname)) {
      setAutoScanState("local-only");
      return;
    }
    if (autoScanState === "discovering" || autoScanState === "analyzing") return;
    if (localDiscovery && autoScanState === "discovered") return;
    if (autoScanConfirmed) {
      void discoverLocalProjects();
      return;
    }
    setAutoScanState("confirm");
  }

  async function discoverLocalProjects() {
    if (!isLoopbackHostname(window.location.hostname)) {
      setExpandedSource("conversation");
      setAutoScanState("local-only");
      return;
    }
    const runId = ++importRun.current;
    companionRequest.current?.abort();
    const controller = new AbortController();
    companionRequest.current = controller;
    setExpandedSource("conversation");
    setEngaged(true);
    setImportAnalysis(null);
    setImportError("");
    setPendingDirectoryScan(null);
    setScanProgress(null);
    setLocalDiscovery(null);
    setSelectedLocalProjectId(null);
    setAutoScanState("discovering");
    setImportPhase("scanning");
    setUploadNote("仅检查 Claude Code 与 Codex 默认会话目录");
    try {
      const response = await fetch(`${COMPANION_ORIGIN}/v1/discover`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-TracePilot-Consent": "1",
        },
        body: JSON.stringify({ confirmed: true }),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(response.status === 403 ? "本机扫描服务拒绝了本次授权。" : COMPANION_UNAVAILABLE);
      }
      const discovery = parseLocalProjectDiscovery(await response.json());
      if (!discovery) throw new Error("本机扫描服务返回了无法识别的项目列表。请重新运行 npm run dev。");
      if (runId !== importRun.current) return;
      setLocalDiscovery(discovery);
      setAutoScanState("discovered");
      setImportPhase("idle");
      setUploadNote("");
      setEngaged(false);
    } catch (error) {
      if (controller.signal.aborted || runId !== importRun.current) return;
      setAutoScanState("error");
      setImportError(error instanceof Error && error.message ? error.message : COMPANION_UNAVAILABLE);
      setImportPhase("error");
      setEngaged(true);
    } finally {
      if (companionRequest.current === controller) companionRequest.current = null;
    }
  }

  async function analyzeLocalProject(project: LocalProjectCandidate) {
    if (!localDiscovery || !isLoopbackHostname(window.location.hostname)) return;
    const runId = ++importRun.current;
    companionRequest.current?.abort();
    const controller = new AbortController();
    companionRequest.current = controller;
    setUseAi(false);
    setSelectedLocalProjectId(project.projectId);
    setAutoScanState("analyzing");
    setEngaged(true);
    setImportAnalysis(null);
    setImportError("");
    setImportPhase("scanning");
    setUploadNote(`${project.title} · ${project.sessionCount} 个会话`);
    try {
      const response = await fetch(`${COMPANION_ORIGIN}/v1/analyze`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-TracePilot-Consent": "1",
        },
        body: JSON.stringify({
          scanId: localDiscovery.scanId,
          projectId: project.projectId,
          confirmed: true,
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(response.status === 404 || response.status === 410
          ? "本机项目列表已失效，请重新自动扫描。"
          : COMPANION_UNAVAILABLE);
      }
      const result = parseImportedAnalysis(await response.json());
      if (!result) throw new Error("本机扫描服务返回了无法识别的分析结果。请重新运行 npm run dev。");
      if (runId !== importRun.current) return;
      setImportAnalysis(result);
      setPendingDirectoryScan(null);
      setScanProgress(null);
      setAutoScanState("idle");
      setSelectedLocalProjectId(null);
      setExpandedSource(null);
      setUploadNote("");
      setImportPhase("ready");
    } catch (error) {
      if (controller.signal.aborted || runId !== importRun.current) return;
      setAutoScanState("discovered");
      setSelectedLocalProjectId(null);
      setImportError(error instanceof Error && error.message ? error.message : COMPANION_UNAVAILABLE);
      setImportPhase("error");
      setEngaged(true);
    } finally {
      if (companionRequest.current === controller) companionRequest.current = null;
    }
  }

  function cancelDirectoryWork() {
    importRun.current += 1;
    companionRequest.current?.abort();
    companionRequest.current = null;
    setPendingDirectoryScan(null);
    setScanProgress(null);
    setUploadNote("");
    setSelectedLocalProjectId(null);
    setAutoScanState(localDiscovery ? "discovered" : "idle");
    setImportPhase(analysis ? "ready" : "idle");
    if (!analysis) setEngaged(false);
  }

  async function indexDirectoryHandle(handle: LocalDirectoryHandle, mode: ImportMode) {
    companionRequest.current?.abort();
    setAutoScanState("idle");
    setLocalDiscovery(null);
    setSelectedLocalProjectId(null);
    const runId = ++importRun.current;
    setEngaged(true);
    setImportAnalysis(null);
    setImportError("");
    setPendingDirectoryScan(null);
    setImportPhase("scanning");
    setScanProgress({
      rootName: handle.name,
      visitedEntries: 0,
      candidateFiles: 0,
      excludedFiles: 0,
      excludedDirectories: 0,
    });
    setUploadNote("建立文件索引");
    try {
      const scan = await scanDirectoryHandle(
        handle,
        mode,
        () => runId === importRun.current,
        (progress) => {
          if (runId !== importRun.current) return;
          setScanProgress(progress);
          setUploadNote(`已检查 ${progress.visitedEntries} 项 · ${progress.candidateFiles} 个候选文件`);
        },
      );
      if (runId !== importRun.current) return;
      if (scan.files.length === 0) {
        setImportError(mode === "conversation" ? "未发现可读取的 Claude 或 Codex 对话" : "未发现可分析的项目文件");
        setImportPhase("error");
        return;
      }
      setScanProgress({
        rootName: scan.rootName,
        visitedEntries: scan.visitedEntries,
        candidateFiles: scan.files.length,
        excludedFiles: scan.excludedFiles,
        excludedDirectories: scan.excludedDirectories,
      });
      setPendingDirectoryScan(scan);
      setImportPhase("indexed");
      setUploadNote("");
    } catch (error) {
      if (runId !== importRun.current) return;
      setImportError(error instanceof Error ? error.message : "目录扫描失败");
      setImportPhase("error");
    }
  }

  function indexDirectoryFiles(files: File[], mode: ImportMode) {
    companionRequest.current?.abort();
    setAutoScanState("idle");
    setLocalDiscovery(null);
    setSelectedLocalProjectId(null);
    const runId = ++importRun.current;
    setUseAi(false);
    setEngaged(true);
    setImportAnalysis(null);
    setImportError("");
    const scan = scanDirectoryFileList(files, mode);
    if (runId !== importRun.current) return;
    if (scan.files.length === 0) {
      setImportError(mode === "conversation" ? "未发现可读取的 Claude 或 Codex 对话" : "未发现可分析的项目文件");
      setImportPhase("error");
      return;
    }
    setScanProgress({
      rootName: scan.rootName,
      visitedEntries: scan.visitedEntries,
      candidateFiles: scan.files.length,
      excludedFiles: scan.excludedFiles,
      excludedDirectories: scan.excludedDirectories,
    });
    setPendingDirectoryScan(scan);
    setImportPhase("indexed");
  }

  function openFallbackDirectoryPicker(mode: ImportMode) {
    fallbackDirectoryMode.current = mode;
    directoryInput.current?.click();
  }

  async function openDirectoryPicker(mode: ImportMode) {
    const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
    if (!window.isSecureContext || typeof picker !== "function") {
      openFallbackDirectoryPicker(mode);
      return;
    }
    try {
      const handle = await picker.call(window, {
        id: mode === "conversation" ? "tracepilot-conversations" : "tracepilot-project",
        mode: "read",
      });
      await indexDirectoryHandle(handle, mode);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setEngaged(true);
      setImportError(error instanceof DOMException && error.name === "NotAllowedError"
        ? "未获得目录读取权限"
        : "无法打开目录，请改用文件选择");
      setImportPhase("error");
    }
  }

  async function readPendingDirectory() {
    const scan = pendingDirectoryScan;
    if (!scan) return;
    const runId = ++importRun.current;
    setImportError("");
    setImportPhase("reading");
    setUploadNote(`正在读取 ${scan.files.length} 个文件`);
    const { inputs, unreadableFiles } = await readDirectorySources(scan, () => runId === importRun.current);
    if (runId !== importRun.current) return;
    if (inputs.length === 0) {
      setImportError("所选文件没有可读取的文本内容");
      setImportPhase("error");
      return;
    }
    const warnings: string[] = [];
    const excludedBySafetyOrType = Math.max(0, scan.excludedFiles - scan.excludedByBudget);
    if (excludedBySafetyOrType > 0 || scan.excludedDirectories > 0) {
      warnings.push(`已按安全与类型规则跳过 ${excludedBySafetyOrType} 个文件和 ${scan.excludedDirectories} 个目录`);
    }
    if (scan.excludedByBudget > 0) warnings.push(`${scan.excludedByBudget} 个文件超出本次容量预算，未读取正文`);
    if (scan.excludedByScanLimit > 0) warnings.push(`${scan.excludedByScanLimit} 个条目因目录索引上限未检查`);
    if (scan.truncatedFiles > 0) {
      warnings.push(scan.mode === "project"
        ? `${scan.truncatedFiles} 个大型项目文件已按结构片段读取`
        : `${scan.truncatedFiles} 个大型对话仅读取最近部分`);
    }
    if (scan.stoppedEarly) warnings.push("已达到目录索引上限；若关键模块未出现，请选择更具体的项目子目录");
    if (unreadableFiles > 0) warnings.push(`${unreadableFiles} 个文件无法读取，已跳过`);
    await analyzeInputs(inputs, runId, {
      mode: scan.mode,
      rootName: scan.rootName,
      excludedFiles: scan.excludedFiles + unreadableFiles,
      excludedDirectories: scan.excludedDirectories,
      truncatedFiles: scan.truncatedFiles,
      warnings,
    });
  }

  function chooseFiles() {
    fileInput.current?.click();
  }

  function loadDemo() {
    importRun.current += 1;
    companionRequest.current?.abort();
    companionRequest.current = null;
    setUseAi(false);
    setPendingDirectoryScan(null);
    setScanProgress(null);
    setImportAnalysis(null);
    setAutoScanState("idle");
    setLocalDiscovery(null);
    setSelectedLocalProjectId(null);
    setEngaged(true);
    setImportError("");
    setImportPhase("demo");
    setUploadNote("已载入 Factor Factory 示例");
  }

  async function startAnalysis() {
    if (!consent) return;
    setProcessing(true);
    let preparedAnalysis = analysis;
    if (analysis && useAi) {
      setAnalysisStage("reconstructing");
      try {
        preparedAnalysis = await enrichWithAi(analysis);
      } catch {
        preparedAnalysis = {
          ...analysis,
          warnings: [...new Set([...analysis.warnings, "AI 深度整理暂不可用，已使用本地结果"])],
        };
      }
      setImportAnalysis(preparedAnalysis);
    }
    confirmScope();
    const stages = analysis ? importedStageCopy : demoStageCopy;
    for (const item of stages) {
      setAnalysisStage(item.id);
      await new Promise((resolve) => window.setTimeout(resolve, 320));
    }
    setAnalysisStage("review_ready");
    if (preparedAnalysis) {
      router.push(`/projects/${preparedAnalysis.id}?view=overview&node=import-source`);
      return;
    }
    router.push("/projects/factor-factory/review?case=auto-submit-policy");
  }

  const visiblePhase = analysis && importPhase === "idle" ? "ready" : importPhase;
  const isEngaged = engaged || Boolean(analysis);
  const phaseProgress = visiblePhase === "reading" ? 36 : visiblePhase === "parsing" ? 72 : 100;
  const activeImportMode = analysis?.importMode ?? pendingDirectoryScan?.mode ?? "conversation";
  const isProjectImport = activeImportMode === "project";
  const phaseTitle = visiblePhase === "reading"
    ? "正在读取文件"
    : visiblePhase === "parsing"
      ? isProjectImport ? "正在重建项目" : "正在解析对话"
      : "解析完成";
  const activeCount = analysis ? isProjectImport ? analysis.fileCount : analysis.messageCount : projectFixture.files;
  const analysisStages = analysis ? importedStageCopy : demoStageCopy;
  const autoScanBusy = autoScanState === "discovering" || autoScanState === "analyzing";
  const autoScanAction = autoScanState === "discovering"
    ? "发现中"
    : autoScanState === "analyzing"
      ? "分析中"
      : autoScanState === "discovered" && localDiscovery
        ? `${localDiscovery.projects.length} 个项目`
        : autoScanState === "error" && autoScanConfirmed
          ? "重试"
          : "自动扫描";

  return (
    <AppChrome immersive>
      <main className={`flow-page ${step === "import" ? "flow-page--cosmic" : ""} ${isEngaged ? "flow-page--engaged" : ""}`}>
        <div className={`spatial-background spatial-background--${step}`} aria-hidden="true">
          <ProjectStarfield engaged={isEngaged || step === "scope"} />
          <div className="cosmic-vignette" />
        </div>
        {step === "import" ? (
          <section className={`cosmic-import ${isEngaged ? "is-engaged" : "is-idle"}`} aria-labelledby="import-title">
            <div className="cosmic-import-stage">
              <h1 id="import-title" className="cosmic-prompt">
                <span>选择项目来源</span><span className="cosmic-caret" aria-hidden="true" />
              </h1>
              <form
                className={`cosmic-command ${dragActive ? "is-dragging" : ""}`}
                onSubmit={(event) => { event.preventDefault(); analyzePaste(); }}
                onDragEnter={(event) => { event.preventDefault(); setDragActive(true); }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={(event) => { if (event.currentTarget === event.target) setDragActive(false); }}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragActive(false);
                  void analyzeFiles(event.dataTransfer.files);
                }}
              >
                <label className="visually-hidden" htmlFor="conversation-paste">对话文本</label>
                <textarea
                  id="conversation-paste"
                  value={pasteText}
                  onChange={(event) => {
                    setPasteText(event.target.value);
                    event.currentTarget.style.height = "auto";
                    event.currentTarget.style.height = `${Math.min(event.currentTarget.scrollHeight, 160)}px`;
                  }}
                  placeholder="粘贴对话文本"
                  autoComplete="off"
                  spellCheck={false}
                  rows={1}
                />
                <button type="submit" disabled={pasteText.trim().length < 8 || visiblePhase === "parsing"}>
                  分析 <Arrow />
                </button>
              </form>
              <div className="local-source-label">或从本机读取</div>
              <div className="local-source-commands" aria-label="本机项目来源">
                <button
                  className={expandedSource === "conversation" ? "is-active" : ""}
                  type="button"
                  aria-expanded={expandedSource === "conversation"}
                  aria-controls="local-conversation-picker"
                  disabled={autoScanBusy}
                  onClick={handleAutoScanEntry}
                >
                  <span>01</span><div><b>本机对话</b><small>Claude Code / Codex</small></div><strong>{autoScanAction}</strong>
                </button>
                {expandedSource === "conversation" && (
                  <div id="local-conversation-picker" className="local-source-panel">
                    {autoScanState === "confirm" && (
                      <section className="local-auto-consent" aria-labelledby="local-auto-consent-title">
                        <span>一次授权</span>
                        <h2 id="local-auto-consent-title">允许发现本机对话项目？</h2>
                        <p>范围仅限 Claude Code 与 Codex 默认会话目录；原文不离开本机。</p>
                        <div className="local-source-actions">
                          <button type="button" onClick={() => {
                            setAutoScanState("idle");
                            setExpandedSource(null);
                          }}>取消</button>
                          <button className="local-source-primary" type="button" onClick={() => {
                            setAutoScanConfirmed(true);
                            void discoverLocalProjects();
                          }}>确认并扫描 <Arrow /></button>
                        </div>
                      </section>
                    )}

                    {autoScanState === "local-only" && (
                      <section className="local-auto-notice" role="status">
                        <b>云端版需要手动选择文件</b>
                        <p>请选择 .codex/sessions/日期目录中的 rollout-*.jsonl；不要选择只含目录信息的 session_index.jsonl。文件只在当前浏览器中解析。</p>
                        <div className="local-source-actions">
                          <button className="local-source-primary" type="button" onClick={chooseFiles}>
                            选择 JSON / JSONL <Arrow />
                          </button>
                        </div>
                      </section>
                    )}

                    {autoScanState === "discovered" && localDiscovery && (
                      <section className="local-project-discovery" aria-labelledby="local-project-discovery-title">
                        <header>
                          <div><span>自动发现完成</span><h2 id="local-project-discovery-title">{localDiscovery.projects.length} 个本机项目</h2></div>
                          <small>选择一个项目继续</small>
                        </header>
                        {localDiscovery.projects.length > 0 ? (
                          <div className="local-project-list">
                            {localDiscovery.projects.map((project) => (
                              <button
                                key={project.projectId}
                                type="button"
                                disabled={selectedLocalProjectId === project.projectId}
                                onClick={() => void analyzeLocalProject(project)}
                              >
                                <div>
                                  <b>{project.title}</b>
                                  <small>{project.sources.join(" + ") || "本机会话"} · {project.sessionCount} 个会话</small>
                                </div>
                                <time dateTime={project.latestAt}>最近 {formatLatestActivity(project.latestAt)}</time>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <p className="local-project-empty">默认目录中没有发现可分析项目。</p>
                        )}
                        {(localDiscovery.partial || localDiscovery.warnings.length > 0) && (
                          <p className="local-project-warning">
                            {localDiscovery.warnings.join("；") || "会话数量较多，当前仅展示最近发现的项目。"}
                          </p>
                        )}
                      </section>
                    )}

                    <details className="local-source-fallback">
                      <summary>手动选择</summary>
                      <div className="local-path-hints">
                        <span><b>Claude Code</b><code>%USERPROFILE%\.claude\projects</code></span>
                        <span><b>Codex</b><code>%USERPROFILE%\.codex\sessions</code></span>
                      </div>
                      <p id="conversation-directory-privacy">只读；请选择具体对话目录，不要选择整个用户目录。</p>
                      <div className="local-source-actions">
                        <button className="local-source-primary" type="button" aria-describedby="conversation-directory-privacy" onClick={() => void openDirectoryPicker("conversation")}>选择目录 <Arrow /></button>
                        <button type="button" onClick={() => openFallbackDirectoryPicker("conversation")}>兼容模式</button>
                        <button type="button" onClick={chooseFiles}>选择单个文件</button>
                      </div>
                    </details>
                  </div>
                )}
                <button
                  className={expandedSource === "project" ? "is-active" : ""}
                  type="button"
                  aria-expanded={expandedSource === "project"}
                  aria-controls="local-project-picker"
                  disabled={autoScanBusy}
                  onClick={() => setExpandedSource((current) => current === "project" ? null : "project")}
                >
                  <span>02</span><div><b>个人项目</b><small>选择项目根目录，无需压缩</small></div><strong>{expandedSource === "project" ? "收起" : "选择文件夹"}</strong>
                </button>
                {expandedSource === "project" && (
                  <div id="local-project-picker" className="local-source-panel">
                    <p id="project-directory-privacy">
                      选择包含 README、package.json、src 等内容的项目根目录。Tracefold 只读索引，并自动排除依赖、构建产物、数据库、二进制文件与常见凭据；无需上传 ZIP。大型仓库最多索引 {LOCAL_IMPORT_LIMITS.maxVisitedEntries.toLocaleString("zh-CN")} 项，并按结构优先级最多纳入 {LOCAL_IMPORT_LIMITS.projectFiles} 个文件。
                    </p>
                    <div className="local-source-actions">
                      <button className="local-source-primary" type="button" aria-describedby="project-directory-privacy" onClick={() => void openDirectoryPicker("project")}>选择个人项目 <Arrow /></button>
                    </div>
                    <details className="local-source-fallback local-source-fallback--compact">
                      <summary>兼容模式</summary>
                      <div className="local-source-actions">
                        <button type="button" onClick={() => openFallbackDirectoryPicker("project")}>浏览器目录选择</button>
                      </div>
                    </details>
                  </div>
                )}
              </div>
              <button className="local-demo-link" type="button" onClick={loadDemo}>载入示例</button>
              <input
                ref={fileInput}
                className="visually-hidden"
                type="file"
                multiple
                accept=".md,.txt,.json,.jsonl,.csv,.html"
                onChange={(event) => {
                  if (event.target.files?.length) void analyzeFiles(event.target.files);
                  event.target.value = "";
                }}
              />
              <input
                ref={(node) => {
                  directoryInput.current = node;
                  if (node) {
                    node.webkitdirectory = true;
                    node.setAttribute("directory", "");
                  }
                }}
                className="visually-hidden"
                type="file"
                multiple
                onChange={(event) => {
                  if (event.target.files?.length) {
                    indexDirectoryFiles(Array.from(event.target.files), fallbackDirectoryMode.current);
                  }
                  event.target.value = "";
                }}
              />
            </div>

            {isEngaged && (
              <div className="cosmic-progressive-reveal" aria-live="polite">
                {visiblePhase === "scanning" && (scanProgress || autoScanBusy) && (
                  <div className="import-live-progress" role="status" aria-busy="true">
                    <div>
                      <b>{autoScanState === "analyzing"
                        ? "正在分析所选项目"
                        : autoScanState === "discovering"
                          ? "正在发现本机项目"
                          : `正在扫描 ${scanProgress?.rootName ?? "所选目录"}`}</b>
                      <span>{uploadNote}</span>
                    </div>
                    <span className="import-progress-track is-indeterminate"><i /></span>
                    <button className="scan-stop-button" type="button" onClick={cancelDirectoryWork}>停止</button>
                  </div>
                )}

                {visiblePhase === "indexed" && pendingDirectoryScan && (
                  <section className="directory-preflight" role="status">
                    <header><div><span>目录索引完成</span><h2>{pendingDirectoryScan.rootName}</h2></div><small>{pendingDirectoryScan.mode === "project" ? "项目文件夹" : "本机对话"}</small></header>
                    <div className="directory-preflight-metrics">
                      <span><b>{pendingDirectoryScan.files.length}</b> 个文件将读取</span>
                      <span><b>{pendingDirectoryScan.truncatedFiles}</b> 个文件片段采样</span>
                      <span><b>{Math.max(0, pendingDirectoryScan.excludedFiles - pendingDirectoryScan.excludedByBudget)}</b> 个文件按规则跳过</span>
                      <span><b>{pendingDirectoryScan.excludedByBudget}</b> 个文件超出预算</span>
                      <span><b>{pendingDirectoryScan.excludedByScanLimit}</b> 个条目未索引</span>
                      <span><b>{formatBytes(pendingDirectoryScan.files.reduce((total, file) => total + file.effectiveSize, 0))}</b> 预计读取</span>
                    </div>
                    {(pendingDirectoryScan.truncatedFiles > 0 || pendingDirectoryScan.stoppedEarly) && (
                      <p>
                        {pendingDirectoryScan.truncatedFiles > 0
                          ? pendingDirectoryScan.mode === "project"
                            ? `${pendingDirectoryScan.truncatedFiles} 个大型项目文件将按头部或头尾片段读取。`
                            : `${pendingDirectoryScan.truncatedFiles} 个大型对话将只读取最近部分。`
                          : ""}
                        {pendingDirectoryScan.stoppedEarly ? "已达到目录索引上限；若关键模块未出现，请选择更具体的项目子目录。" : ""}
                      </p>
                    )}
                    <div className="directory-preflight-actions">
                      <button className="button button--quiet" type="button" onClick={cancelDirectoryWork}>重新选择</button>
                      <button className="button button--primary" type="button" onClick={() => void readPendingDirectory()}>读取并解析 <Arrow /></button>
                    </div>
                  </section>
                )}

                {(visiblePhase === "reading" || visiblePhase === "parsing") && (
                  <div className="import-live-progress" role="status">
                    <div><b>{phaseTitle}</b><span>{uploadNote}</span></div>
                    <span className="import-progress-track"><i style={{ width: `${phaseProgress}%` }} /></span>
                  </div>
                )}

                {importError && <div className="import-error" role="alert">{importError}</div>}

                {analysis && visiblePhase === "ready" && (
                  <section className="import-analysis-result" aria-labelledby="analysis-result-title">
                    <header>
                      <div><span>{isProjectImport ? "项目目录整理" : "本机记录整理"} · 本地完成</span><h2 id="analysis-result-title">{analysis.projectTitle}</h2></div>
                      <small>自动识别 · 待你确认</small>
                    </header>
                    <div className="import-metrics" aria-label="解析结果">
                      <span><b>{isProjectImport ? analysis.fileCount : analysis.messageCount}</b> {isProjectImport ? "个文件" : "条消息"}</span>
                      <span><b>{analysis.counts.decision}</b> 条当前方向</span>
                      <span><b>{analysis.counts.open_loop}</b> 个下一步</span>
                      <span><b>{analysis.counts.error}</b> 个已知问题</span>
                      <span><b>{analysis.counts.abandoned}</b> 条已停止方向</span>
                    </div>
                    <div className="import-finding-preview">
                      {(["decision", "open_loop", "abandoned", "error"] as const).map((kind) => {
                        const finding = analysis.findings.find((item) => item.kind === kind);
                        return (
                          <article key={kind} className={`import-finding import-finding--${kind}`}>
                            <span>{findingLabels[kind]}</span>
                            <p>{finding?.excerpt ?? "暂未发现明确线索"}</p>
                            {finding && <small>{finding.source}</small>}
                          </article>
                        );
                      })}
                    </div>
                    <details className="import-source-list">
                      <summary>来源 <strong>{analysis.fileCount} 个文件 · {formatBytes(analysis.totalBytes)}</strong></summary>
                      <div>
                        {analysis.sourceFiles.slice(0, 100).map((file) => <span key={file}>{file}</span>)}
                        {analysis.sourceFiles.length > 100 && <span>另有 {analysis.sourceFiles.length - 100} 个来源将在导出包中保留</span>}
                      </div>
                    </details>
                    {analysis.warnings.length > 0 && <p className="import-warning">{analysis.warnings.join("；")}</p>}
                  </section>
                )}

                {visiblePhase === "demo" && (
                  <>
                    <div className="cosmic-panel-heading"><b>Factor Factory</b><span>{uploadNote}</span></div>
                    <details className="cosmic-source-details">
                      <summary><span><b>来源</b></span><strong>{selectedFiles} / {projectFixture.files} 个文件</strong></summary>
                      <div className="source-grid cosmic-source-grid">
                        {sources.map((source) => {
                          const checked = state.selectedSourceIds.includes(source.id);
                          return (
                            <button
                              key={source.id}
                              className={`source-card source-card--${source.tone} ${checked ? "is-selected" : ""}`}
                              type="button"
                              aria-pressed={checked}
                              onClick={() => toggleSource(source.id)}
                            >
                              <div className="source-card-top"><span className="source-kind">{source.kind}</span><CheckMark checked={checked} /></div>
                              <h3>{source.title}</h3>
                              <strong>{source.countLabel}</strong>
                            </button>
                          );
                        })}
                      </div>
                    </details>
                  </>
                )}

                {(analysis || visiblePhase === "demo") && (
                  <div className="cosmic-next-step">
                    <div className="cosmic-privacy-strip" role="status">
                      <span className="cosmic-privacy-signal" aria-hidden="true" />
                      <div><b>内容仅在本机处理</b><small>确认后生成可继续工作的项目状态</small></div>
                    </div>
                    <button className="button button--primary button--large" type="button" disabled={!analysis && selectedFiles === 0} onClick={openScope}>
                      确认范围 <Arrow />
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        ) : (
          <div className="flow-wrap">
            <ol className="flow-steps" aria-label="项目重建流程">
              <li className="is-complete"><span>1</span><b>导入</b></li>
              <li className="is-active"><span>2</span><b>范围</b></li>
              {analysis ? <li><span>3</span><b>概览</b></li> : <><li><span>3</span><b>确认</b></li><li><span>4</span><b>概览</b></li></>}
            </ol>

            <section className="flow-content" aria-labelledby="scope-title">
              <div className="page-heading-row">
                <div>
                  <h1 id="scope-title">确认分析范围</h1>
                  <p>{analysis ? isProjectImport ? `${analysis.fileCount} 个文件，${analysis.findings.length} 条待确认线索。原文留在本机。` : `${analysis.messageCount} 条消息，${analysis.findings.length} 条待确认线索。原文留在本机。` : "仅分析脱敏后的相关片段，原始文件留在本机。"}</p>
                </div>
                <div className="scope-total"><strong>{activeCount}</strong><span>{analysis ? isProjectImport ? "个文件" : "条消息" : "个文件"}</span></div>
              </div>

              <div className="scope-boundaries">
                <section className="panel boundary-card boundary-card--local">
                  <span className="eyebrow">留在本机</span>
                  <h2>原始文件与凭据</h2>
                  <ul><li>原始对话与本地路径</li><li>数据库、密钥和无关文件</li></ul>
                </section>
                <section className="panel boundary-card boundary-card--send">
                  <span className="eyebrow">写入项目</span>
                  <h2>可回溯的项目线索</h2>
                  <ul><li>当前方向、下一步与项目经验</li><li>相关摘录与来源位置</li></ul>
                </section>
              </div>

              {analysis ? (
                <details className="scope-details panel">
                  <summary><span><b>解析摘要</b><small>{analysis.formatLabel} · {formatBytes(analysis.totalBytes)}</small></span></summary>
                  <div className="scope-import-summary">
                    <span><b>{isProjectImport ? analysis.fileCount : analysis.conversationCount}</b> {isProjectImport ? "个文件" : "段对话"}</span>
                    <span><b>{isProjectImport ? analysis.messageCount : analysis.humanMessageCount}</b> {isProjectImport ? "条可用记录" : "条人类消息"}</span>
                    <span><b>{isProjectImport ? (analysis.excludedFiles ?? 0) + (analysis.excludedDirectories ?? 0) : analysis.assistantMessageCount}</b> {isProjectImport ? "项自动排除" : "条 AI 消息"}</span>
                    <span><b>{analysis.modules.length}</b> 个主题模块</span>
                  </div>
                </details>
              ) : (
                <details className="scope-details panel">
                  <summary><span><b>自动排除与脱敏</b><small>38,933 个文件 · 633.3 MiB 留在本机</small></span></summary>
                  <div className="scope-table" role="table" aria-label="排除范围">
                    <div className="scope-row scope-row--head" role="row"><span>范围</span><span>数量</span><span>大小</span><span>原因</span></div>
                    {exclusions.map((item) => <div className="scope-row" role="row" key={item.path}><code>{item.path}</code><span>{item.files}</span><span>{item.size}</span><p>{item.reason}</p></div>)}
                  </div>
                </details>
              )}

              {analysis && (
                <label className={`ai-organize-option ${useAi ? "is-checked" : ""}`}>
                  <input
                    type="checkbox"
                    checked={useAi}
                    onChange={(event) => {
                      setUseAi(event.target.checked);
                      setConsent(false);
                    }}
                  />
                  <span>
                    <b>AI 深度整理 <em>可选</em></b>
                    <small>生成一句话现状、项目主题和 3 个下一步；只发送脱敏后的结构与短摘录，不发送完整项目。</small>
                  </span>
                  <strong>{useAi ? "已开启" : "开启"}</strong>
                </label>
              )}

              <label className={`consent-row ${consent ? "is-checked" : ""}`}>
                <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
                <CheckMark checked={consent} />
                <span><b>确认以上范围</b><small>{useAi && analysis ? "原始文件不上传，仅发送脱敏后的项目摘要。" : "原始文件不修改，数据库与凭据不上传。"}</small></span>
              </label>

              <div className="flow-footer flow-footer--simple">
                <button className="button button--quiet" type="button" onClick={() => router.push("/projects/new?step=import")}><Arrow direction="left" /> 返回</button>
                <button className="button button--primary button--large" type="button" disabled={!consent || processing} onClick={startAnalysis}>
                  {processing ? useAi && analysis ? "AI 正在整理概览…" : "正在生成…" : analysis ? useAi ? "用 AI 整理项目概览" : "生成项目概览" : "开始分析"} <Arrow />
                </button>
              </div>
            </section>
          </div>
        )}
      </main>

      {processing && (
        <div className="analysis-overlay" role="dialog" aria-modal="true" aria-label="正在重建项目">
          <div className="analysis-modal">
            <h2>{useAi && analysis ? "AI 正在整理项目概览" : "正在生成项目概览"}</h2>
            <div className="analysis-stages" aria-live="polite">
              {analysisStages.map((item, index) => {
                const currentIndex = analysisStages.findIndex((stage) => stage.id === state.analysisStage);
                const complete = currentIndex > index || state.analysisStage === "review_ready";
                const active = item.id === state.analysisStage;
                return (
                  <div key={item.id} className={`${active ? "is-active" : ""} ${complete ? "is-complete" : ""}`}>
                    <span>{complete ? "✓" : index + 1}</span><div><b>{item.label}</b><small>{item.detail}</small></div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </AppChrome>
  );
}
