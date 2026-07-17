import type { ImportMode } from "./domain";
import type { ConversationSourceInput } from "./conversation-parser";

export interface LocalFileDescriptor {
  relativePath: string;
  size: number;
  lastModified: number;
}

export interface LocalFileCandidate extends LocalFileDescriptor {
  file: File;
  effectiveSize: number;
  truncated: boolean;
  analysisKind: NonNullable<ConversationSourceInput["analysisKind"]>;
  readStrategy: LocalFileReadStrategy;
}

export type LocalFileReadStrategy = "full" | "head" | "tail" | "head_tail";

function analysisKindFor(mode: ImportMode, relativePath: string): ConversationSourceInput["analysisKind"] {
  if (mode === "conversation") return "conversation";
  const extension = extensionOf(relativePath);
  if (extension === "md" || extension === "txt" || extension === "jsonl") return "document";
  if (extension === "json" && /(?:conversation|chat|handoff|decision|review|history)/iu.test(relativePath)) {
    return "document";
  }
  return "artifact";
}

export interface DirectoryScanProgress {
  rootName: string;
  visitedEntries: number;
  candidateFiles: number;
  excludedFiles: number;
  excludedDirectories: number;
}

export interface DirectoryScanResult {
  mode: ImportMode;
  rootName: string;
  files: LocalFileCandidate[];
  visitedEntries: number;
  excludedFiles: number;
  excludedByBudget: number;
  excludedByScanLimit: number;
  excludedDirectories: number;
  truncatedFiles: number;
  stoppedEarly: boolean;
}

export interface DirectoryScanOptions {
  maxVisitedEntries?: number;
  maxDepth?: number;
}

export interface ConversationUploadOptions {
  maxFiles?: number;
  maxJsonlBytes?: number;
  maxStructuredFileBytes?: number;
  maxTotalBytes?: number;
}

export interface ConversationUploadReadResult {
  inputs: ConversationSourceInput[];
  totalReadBytes: number;
  truncatedFiles: number;
  warnings: string[];
}

interface LocalFileHandle {
  kind: "file";
  name: string;
  getFile(): Promise<File>;
}

export interface LocalDirectoryHandle {
  kind: "directory";
  name: string;
  values(): AsyncIterableIterator<LocalFileHandle | LocalDirectoryHandle>;
}

const MAX_VISITED_ENTRIES = 25_000;
const MAX_SCAN_DEPTH = 20;
const CONVERSATION_FILE_LIMIT = 8;
const CONVERSATION_FILE_READ_BYTES = 8 * 1024 * 1024;
const CONVERSATION_TOTAL_BYTES = 16 * 1024 * 1024;
const PROJECT_FILE_LIMIT = 600;
const PROJECT_DOCUMENT_READ_BYTES = 2 * 1024 * 1024;
const PROJECT_ARTIFACT_READ_BYTES = 128 * 1024;
const PROJECT_TOTAL_BYTES = 64 * 1024 * 1024;
const CONVERSATION_UPLOAD_FILE_LIMIT = 40;
const CONVERSATION_UPLOAD_JSONL_BYTES = 64 * 1024 * 1024;
const CONVERSATION_UPLOAD_STRUCTURED_FILE_BYTES = 64 * 1024 * 1024;
const CONVERSATION_UPLOAD_TOTAL_BYTES = 128 * 1024 * 1024;
const PROJECT_CATEGORY_FILE_LIMITS = {
  docs: 160,
  source: 280,
  test: 80,
  config: 40,
  other: 40,
} as const;
const PROJECT_CATEGORY_BYTE_LIMITS = {
  docs: 24 * 1024 * 1024,
  source: 24 * 1024 * 1024,
  test: 8 * 1024 * 1024,
  config: 4 * 1024 * 1024,
  other: 4 * 1024 * 1024,
} as const;

export const LOCAL_IMPORT_LIMITS = {
  maxVisitedEntries: MAX_VISITED_ENTRIES,
  maxDepth: MAX_SCAN_DEPTH,
  conversationFiles: CONVERSATION_FILE_LIMIT,
  conversationFileBytes: CONVERSATION_FILE_READ_BYTES,
  conversationTotalBytes: CONVERSATION_TOTAL_BYTES,
  projectFiles: PROJECT_FILE_LIMIT,
  projectDocumentBytes: PROJECT_DOCUMENT_READ_BYTES,
  projectArtifactBytes: PROJECT_ARTIFACT_READ_BYTES,
  projectTotalBytes: PROJECT_TOTAL_BYTES,
} as const;

export const CONVERSATION_UPLOAD_LIMITS = {
  files: CONVERSATION_UPLOAD_FILE_LIMIT,
  jsonlBytes: CONVERSATION_UPLOAD_JSONL_BYTES,
  structuredFileBytes: CONVERSATION_UPLOAD_STRUCTURED_FILE_BYTES,
  totalBytes: CONVERSATION_UPLOAD_TOTAL_BYTES,
} as const;

const excludedDirectories = new Set([
  ".git",
  ".hg",
  ".svn",
  ".next",
  ".nuxt",
  ".output",
  ".svelte-kit",
  ".cache",
  ".parcel-cache",
  ".turbo",
  ".vite",
  ".wrangler",
  ".vercel",
  ".idea",
  ".vscode",
  ".venv",
  ".tox",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  ".pnpm-store",
  ".yarn",
  ".ssh",
  ".aws",
  ".azure",
  ".gcloud",
  ".kube",
  ".docker",
  ".claude",
  ".codex",
  ".cursor",
  ".obsidian",
  "__pycache__",
  "node_modules",
  "bower_components",
  "vendor",
  "dist",
  "build",
  "out",
  "coverage",
  "target",
  "venv",
  "env",
  "site-packages",
  "tmp",
  "temp",
  "logs",
]);

const rootOnlyHeavyDirectories = new Set([
  "checkpoints",
  "data",
  "datasets",
  "models",
]);

const conversationNoiseDirectories = new Set([
  "ambient-suggestions",
  "attachments",
  "browser",
  "cache",
  "computer-use",
  "daemon",
  "file-history",
  "logs",
  "plugins",
  "process_manager",
  "sandbox-secrets",
  "session-env",
  "shell-snapshots",
  "skills",
  "sqlite",
  "tasks",
  "telemetry",
  "vendor_imports",
]);

const conversationExtensions = new Set(["json", "jsonl"]);
const projectExtensions = new Set([
  "adoc",
  "c",
  "cc",
  "cpp",
  "cs",
  "css",
  "csv",
  "go",
  "gql",
  "gradle",
  "graphql",
  "h",
  "hpp",
  "html",
  "ini",
  "ipynb",
  "java",
  "js",
  "json",
  "jsonl",
  "jsx",
  "kt",
  "less",
  "md",
  "mjs",
  "php",
  "ps1",
  "properties",
  "proto",
  "py",
  "rb",
  "rs",
  "rst",
  "scss",
  "sh",
  "sql",
  "svelte",
  "swift",
  "toml",
  "ts",
  "tsx",
  "txt",
  "vue",
  "xml",
  "yaml",
  "yml",
]);

const projectFileNames = new Set([
  "cmakelists.txt",
  "dockerfile",
  "justfile",
  "makefile",
  "procfile",
]);

const excludedFileNames = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "poetry.lock",
  "cargo.lock",
  "uv.lock",
  "auth.json",
  "credentials.json",
  "service-account.json",
  "history.jsonl",
  "session_index.jsonl",
  ".npmrc",
  ".pypirc",
  ".netrc",
  ".git-credentials",
]);

function normalizePath(value: string) {
  return value.normalize("NFC").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

function pathSegments(value: string) {
  return normalizePath(value).split("/").filter(Boolean);
}

function extensionOf(value: string) {
  const name = pathSegments(value).at(-1) ?? "";
  const index = name.lastIndexOf(".");
  return index >= 0 ? name.slice(index + 1).toLowerCase() : "";
}

function baseName(value: string) {
  return pathSegments(value).at(-1)?.toLowerCase() ?? "";
}

function isSensitiveFile(value: string) {
  const name = baseName(value);
  return /^\.env(?:\.|$)/u.test(name)
    || /^\.dev\.vars(?:\.|$)/u.test(name)
    || /^(?:id_rsa|id_ed25519)(?:\.|$)/u.test(name)
    || name === "authorized_keys"
    || excludedFileNames.has(name)
    || /\.(?:pem|key|p12|pfx|crt|cer|der|keystore|jks|db|sqlite|sqlite3)$/iu.test(name)
    || /^(?:credentials?|secrets?|tokens?)(?:[._-].*)?\.(?:json|ya?ml|toml|txt)$/iu.test(name);
}

export function classifyLocalPath(relativePath: string, mode: ImportMode) {
  if (relativePath.includes("\u0000") || /^[a-z]:[\\/]|^(?:\\\\|\/\/)/iu.test(relativePath)) {
    return { include: false, reason: "invalid_path" as const };
  }
  const segments = pathSegments(relativePath);
  if (segments.includes("..")) return { include: false, reason: "invalid_path" as const };
  const directoryMatch = segments.slice(0, -1).find((segment, index) => (
    shouldExcludeDirectory(segment, mode, segments.slice(0, index + 1).join("/"))
  ));
  if (directoryMatch) return { include: false, reason: "excluded_directory" as const };
  if (isSensitiveFile(relativePath)) return { include: false, reason: "sensitive_file" as const };
  const extension = extensionOf(relativePath);
  const supported = mode === "conversation"
    ? conversationExtensions.has(extension)
    : projectExtensions.has(extension) || projectFileNames.has(baseName(relativePath));
  return supported
    ? { include: true, reason: "supported" as const }
    : { include: false, reason: "unsupported_file" as const };
}

function projectPriority(relativePath: string) {
  const path = normalizePath(relativePath).toLowerCase();
  const name = baseName(path);
  if (/^readme(?:\.|$)/u.test(name)) return 0;
  if (/(^|\/)(?:docs?|specs?|design|architecture)(\/|$)/u.test(path)) return 1;
  if (/(^|\/)(?:src|app|lib|features|packages)(\/|$)/u.test(path)) return 2;
  if (/(^|\/)(?:tests?|__tests__)(\/|$)/u.test(path)) return 3;
  if (/\.(?:json|toml|ya?ml|ini)$/u.test(path)) return 4;
  return 5;
}

function projectGroup(relativePath: string) {
  const segments = pathSegments(relativePath).map((segment) => segment.toLowerCase());
  if (segments.length <= 1) return "__root__";
  if (/^(?:apps|features|modules|packages|services)$/u.test(segments[0]) && segments[1]) {
    return `${segments[0]}/${segments[1]}`;
  }
  return segments[0];
}

type ProjectFileCategory = keyof typeof PROJECT_CATEGORY_FILE_LIMITS;

function projectCategory(relativePath: string): ProjectFileCategory {
  const path = normalizePath(relativePath).toLowerCase();
  const name = baseName(path);
  if (/^readme(?:\.|$)/u.test(name) || /(^|\/)(?:docs?|specs?|design|architecture)(\/|$)/u.test(path)) return "docs";
  if (/(^|\/)(?:tests?|__tests__)(\/|$)/u.test(path)) return "test";
  if (/(^|\/)(?:src|app|lib|features|packages|services|modules)(\/|$)/u.test(path)) return "source";
  if (/\.(?:json|toml|ya?ml|ini|xml)$/u.test(path)) return "config";
  return "other";
}

function interleaveProjectEntries<T extends LocalFileDescriptor>(entries: T[]) {
  const priorities = new Map<number, Map<string, T[]>>();
  entries.forEach((entry) => {
    const priority = projectPriority(entry.relativePath);
    const groups = priorities.get(priority) ?? new Map<string, T[]>();
    const group = projectGroup(entry.relativePath);
    const bucket = groups.get(group) ?? [];
    bucket.push(entry);
    groups.set(group, bucket);
    priorities.set(priority, groups);
  });

  const ordered: T[] = [];
  [...priorities.keys()].sort((left, right) => left - right).forEach((priority) => {
    const groups = [...(priorities.get(priority)?.entries() ?? [])]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([, bucket]) => bucket.sort((left, right) => left.relativePath.localeCompare(right.relativePath)));
    let remaining = true;
    for (let index = 0; remaining; index += 1) {
      remaining = false;
      groups.forEach((bucket) => {
        const entry = bucket[index];
        if (!entry) return;
        ordered.push(entry);
        remaining = true;
      });
    }
  });
  return ordered;
}

export function planLocalFiles<T extends LocalFileDescriptor>(entries: T[], mode: ImportMode) {
  const sorted = mode === "conversation"
    ? [...entries].sort((a, b) => b.lastModified - a.lastModified || a.relativePath.localeCompare(b.relativePath))
    : interleaveProjectEntries(entries);
  type PlannedEntry = T & {
    effectiveSize: number;
    truncated: boolean;
    analysisKind: NonNullable<ConversationSourceInput["analysisKind"]>;
    readStrategy: LocalFileReadStrategy;
    category?: ProjectFileCategory;
  };
  const selected: PlannedEntry[] = [];
  const deferred: PlannedEntry[] = [];
  const maxFiles = mode === "conversation" ? CONVERSATION_FILE_LIMIT : PROJECT_FILE_LIMIT;
  const totalLimit = mode === "conversation" ? CONVERSATION_TOTAL_BYTES : PROJECT_TOTAL_BYTES;
  let totalBytes = 0;
  let excludedByLimit = 0;
  let truncatedFiles = 0;
  const categoryFiles: Record<ProjectFileCategory, number> = { docs: 0, source: 0, test: 0, config: 0, other: 0 };
  const categoryBytes: Record<ProjectFileCategory, number> = { docs: 0, source: 0, test: 0, config: 0, other: 0 };

  for (const entry of sorted) {
    if (entry.size <= 0) {
      excludedByLimit += 1;
      continue;
    }
    const analysisKind = analysisKindFor(mode, entry.relativePath) ?? "artifact";
    const perFileLimit = mode === "conversation"
      ? CONVERSATION_FILE_READ_BYTES
      : analysisKind === "artifact"
        ? PROJECT_ARTIFACT_READ_BYTES
        : PROJECT_DOCUMENT_READ_BYTES;
    const effectiveSize = Math.min(entry.size, perFileLimit);
    const truncated = effectiveSize < entry.size;
    const readStrategy: LocalFileReadStrategy = !truncated
      ? "full"
      : mode === "conversation"
        ? "tail"
        : analysisKind === "artifact"
          ? "head"
          : "head_tail";
    const category = mode === "project" ? projectCategory(entry.relativePath) : undefined;
    const planned: PlannedEntry = {
      ...entry,
      effectiveSize,
      truncated,
      analysisKind,
      readStrategy,
      category,
    };
    if (selected.length >= maxFiles || totalBytes + effectiveSize > totalLimit) {
      excludedByLimit += 1;
      continue;
    }
    if (
      category
      && (
        categoryFiles[category] >= PROJECT_CATEGORY_FILE_LIMITS[category]
        || categoryBytes[category] + effectiveSize > PROJECT_CATEGORY_BYTE_LIMITS[category]
      )
    ) {
      deferred.push(planned);
      continue;
    }
    selected.push(planned);
    totalBytes += effectiveSize;
    if (category) {
      categoryFiles[category] += 1;
      categoryBytes[category] += effectiveSize;
    }
  }

  for (const planned of deferred) {
    if (selected.length >= maxFiles || totalBytes + planned.effectiveSize > totalLimit) {
      excludedByLimit += 1;
      continue;
    }
    selected.push(planned);
    totalBytes += planned.effectiveSize;
  }

  selected.forEach((entry) => {
    if (entry.truncated) truncatedFiles += 1;
  });
  if (mode === "project") {
    selected.sort((left, right) => projectPriority(left.relativePath) - projectPriority(right.relativePath)
      || left.relativePath.localeCompare(right.relativePath));
  }

  return { selected, totalBytes, excludedByLimit, truncatedFiles };
}

function shouldExcludeDirectory(name: string, mode: ImportMode, relativePath = name) {
  const normalized = name.toLowerCase();
  return excludedDirectories.has(normalized)
    || (rootOnlyHeavyDirectories.has(normalized) && pathSegments(relativePath).length === 1)
    || (mode === "conversation" && conversationNoiseDirectories.has(normalized));
}

export async function scanDirectoryHandle(
  root: LocalDirectoryHandle,
  mode: ImportMode,
  shouldContinue: () => boolean,
  onProgress?: (progress: DirectoryScanProgress) => void,
  options: DirectoryScanOptions = {},
): Promise<DirectoryScanResult> {
  const candidates: Array<LocalFileDescriptor & { file: File }> = [];
  let visitedEntries = 0;
  let excludedFiles = 0;
  let excludedDirectoryCount = 0;
  let stoppedEarly = false;
  const maxVisitedEntries = options.maxVisitedEntries ?? MAX_VISITED_ENTRIES;
  const maxDepth = options.maxDepth ?? MAX_SCAN_DEPTH;

  function scanEntryPriority(entry: LocalFileHandle | LocalDirectoryHandle, prefix: string) {
    if (mode === "conversation") return 0;
    const relativePath = normalizePath(`${prefix}/${entry.name}`);
    if (entry.kind === "file") return projectPriority(relativePath);
    const normalized = entry.name.toLowerCase();
    if (/^(?:docs?|specs?|design|architecture)$/u.test(normalized)) return 1;
    if (/^(?:apps?|features?|lib|modules?|packages?|services?|src)$/u.test(normalized)) return 2;
    if (/^(?:tests?|__tests__)$/u.test(normalized)) return 3;
    return 6;
  }

  type DirectoryQueueItem = {
    directory: LocalDirectoryHandle;
    prefix: string;
    depth: number;
    iterator: AsyncIterableIterator<LocalFileHandle | LocalDirectoryHandle>;
  };
  const queue: DirectoryQueueItem[] = [{
    directory: root,
    prefix: "",
    depth: 0,
    iterator: root.values(),
  }];
  const directoryBatchSize = 256;

  while (queue.length > 0 && shouldContinue()) {
    if (visitedEntries >= maxVisitedEntries) {
      stoppedEarly = true;
      break;
    }
    const current = queue.shift()!;
    if (current.depth > maxDepth) {
      stoppedEarly = true;
      continue;
    }

    const batch: Array<LocalFileHandle | LocalDirectoryHandle> = [];
    let iteratorDone = false;
    const batchLimit = Math.min(directoryBatchSize, maxVisitedEntries - visitedEntries);
    while (batch.length < batchLimit && shouldContinue()) {
      const next = await current.iterator.next();
      if (next.done) {
        iteratorDone = true;
        break;
      }
      batch.push(next.value);
    }
    batch.sort((left, right) => mode === "conversation"
      ? right.name.localeCompare(left.name)
      : scanEntryPriority(left, current.prefix) - scanEntryPriority(right, current.prefix)
        || left.name.localeCompare(right.name));

    for (const entry of batch) {
      if (!shouldContinue()) break;
      if (visitedEntries >= maxVisitedEntries) {
        stoppedEarly = true;
        break;
      }
      visitedEntries += 1;
      const relativePath = normalizePath(`${current.prefix}/${entry.name}`);
      if (entry.kind === "directory") {
        if (shouldExcludeDirectory(entry.name, mode, relativePath)) {
          excludedDirectoryCount += 1;
        } else if (current.depth + 1 > maxDepth) {
          stoppedEarly = true;
        } else {
          queue.push({
            directory: entry,
            prefix: relativePath,
            depth: current.depth + 1,
            iterator: entry.values(),
          });
        }
      } else {
        const classification = classifyLocalPath(relativePath, mode);
        if (!classification.include) {
          excludedFiles += 1;
        } else {
          try {
            const file = await entry.getFile();
            candidates.push({
              file,
              relativePath,
              size: file.size,
              lastModified: file.lastModified,
            });
          } catch {
            excludedFiles += 1;
          }
        }
      }
      if (visitedEntries % 25 === 0) {
        onProgress?.({
          rootName: root.name,
          visitedEntries,
          candidateFiles: candidates.length,
          excludedFiles,
          excludedDirectories: excludedDirectoryCount,
        });
      }
    }

    if (!iteratorDone && visitedEntries >= maxVisitedEntries) {
      stoppedEarly = true;
    } else if (!iteratorDone && shouldContinue()) {
      queue.push(current);
    }
  }
  if (queue.length > 0 && visitedEntries >= maxVisitedEntries) stoppedEarly = true;
  const plan = planLocalFiles(candidates, mode);
  const selectedFiles: LocalFileCandidate[] = plan.selected.map((item) => ({
    file: item.file,
    relativePath: item.relativePath,
    size: item.size,
    lastModified: item.lastModified,
    effectiveSize: item.effectiveSize,
    truncated: item.truncated,
    analysisKind: item.analysisKind,
    readStrategy: item.readStrategy,
  }));
  return {
    mode,
    rootName: root.name,
    files: selectedFiles,
    visitedEntries,
    excludedFiles: excludedFiles + plan.excludedByLimit,
    excludedByBudget: plan.excludedByLimit,
    excludedByScanLimit: 0,
    excludedDirectories: excludedDirectoryCount,
    truncatedFiles: plan.truncatedFiles,
    stoppedEarly,
  };
}

export function scanDirectoryFileList(
  files: File[],
  mode: ImportMode,
  options: DirectoryScanOptions = {},
): DirectoryScanResult {
  const firstPath = files.find((file) => file.webkitRelativePath)?.webkitRelativePath ?? "";
  const rootName = pathSegments(firstPath)[0] ?? "所选目录";
  const candidates: Array<LocalFileDescriptor & { file: File }> = [];
  const excludedDirectoryPaths = new Set<string>();
  let excludedFiles = 0;
  const indexedFiles = files.map((file) => {
    const pickerPath = normalizePath(file.webkitRelativePath || file.name);
    const pickerSegments = pathSegments(pickerPath);
    const relativePath = pickerSegments.length > 1
      ? pickerSegments.slice(1).join("/")
      : pickerPath;
    return {
      file,
      relativePath,
      size: file.size,
      lastModified: file.lastModified,
    };
  });
  const orderedFiles = mode === "project"
    ? interleaveProjectEntries(indexedFiles)
    : [...indexedFiles].sort((left, right) => right.lastModified - left.lastModified || left.relativePath.localeCompare(right.relativePath));
  const maxVisitedEntries = options.maxVisitedEntries ?? MAX_VISITED_ENTRIES;
  const filesWithinScanLimit = orderedFiles.slice(0, maxVisitedEntries);
  const excludedByScanLimit = Math.max(0, orderedFiles.length - filesWithinScanLimit.length);
  filesWithinScanLimit.forEach(({ file, relativePath }) => {
    const classification = classifyLocalPath(relativePath, mode);
    if (!classification.include) {
      excludedFiles += 1;
      if (classification.reason === "excluded_directory") {
        const segments = pathSegments(relativePath);
        const excludedIndex = segments.slice(0, -1).findIndex((segment, index) => (
          shouldExcludeDirectory(segment, mode, segments.slice(0, index + 1).join("/"))
        ));
        if (excludedIndex >= 0) excludedDirectoryPaths.add(segments.slice(0, excludedIndex + 1).join("/"));
      }
      return;
    }
    candidates.push({
      file,
      relativePath,
      size: file.size,
      lastModified: file.lastModified,
    });
  });
  const plan = planLocalFiles(candidates, mode);
  return {
    mode,
    rootName,
    files: plan.selected.map((item) => ({
      file: item.file,
      relativePath: item.relativePath,
      size: item.size,
      lastModified: item.lastModified,
      effectiveSize: item.effectiveSize,
      truncated: item.truncated,
      analysisKind: item.analysisKind,
      readStrategy: item.readStrategy,
    })),
    visitedEntries: filesWithinScanLimit.length,
    excludedFiles: excludedFiles + plan.excludedByLimit,
    excludedByBudget: plan.excludedByLimit,
    excludedByScanLimit,
    excludedDirectories: excludedDirectoryPaths.size,
    truncatedFiles: plan.truncatedFiles,
    stoppedEarly: excludedByScanLimit > 0,
  };
}

export async function readDirectorySources(
  scan: DirectoryScanResult,
  shouldContinue: () => boolean,
): Promise<{ inputs: ConversationSourceInput[]; unreadableFiles: number }> {
  const inputs: ConversationSourceInput[] = [];
  let unreadableFiles = 0;
  for (const candidate of scan.files) {
    if (!shouldContinue()) return { inputs: [], unreadableFiles };
    try {
      let text = "";
      if (candidate.readStrategy === "full") {
        text = await candidate.file.slice(0, candidate.effectiveSize).text();
      } else if (candidate.readStrategy === "head") {
        text = await candidate.file.slice(0, candidate.effectiveSize).text();
      } else if (candidate.readStrategy === "tail") {
        const start = Math.max(0, candidate.file.size - candidate.effectiveSize);
        text = await candidate.file.slice(start).text();
        const firstNewline = text.indexOf("\n");
        if (firstNewline >= 0) text = text.slice(firstNewline + 1);
      } else {
        const headBytes = Math.ceil(candidate.effectiveSize / 2);
        const tailBytes = candidate.effectiveSize - headBytes;
        let head = await candidate.file.slice(0, headBytes).text();
        let tail = await candidate.file.slice(Math.max(0, candidate.file.size - tailBytes)).text();
        const lastHeadNewline = head.lastIndexOf("\n");
        if (lastHeadNewline > 0) head = head.slice(0, lastHeadNewline);
        const firstTailNewline = tail.indexOf("\n");
        if (firstTailNewline >= 0) tail = tail.slice(firstTailNewline + 1);
        const gapMarker = /\.jsonl$/iu.test(candidate.relativePath)
          ? '{"type":"tracefold_sample_gap","message":"middle content omitted by large-project sampling"}'
          : "[...中间内容已按大项目策略省略...]";
        text = `${head}\n\n${gapMarker}\n\n${tail}`;
      }
      if (!text.trim() || text.includes("\u0000")) {
        unreadableFiles += 1;
        continue;
      }
      inputs.push({
        name: candidate.relativePath,
        text,
        size: candidate.effectiveSize,
        type: candidate.file.type,
        analysisKind: candidate.analysisKind,
      });
    } catch {
      unreadableFiles += 1;
    }
  }
  return { inputs, unreadableFiles };
}

export async function readConversationUploadSources(
  files: File[],
  shouldContinue: () => boolean = () => true,
  options: ConversationUploadOptions = {},
): Promise<ConversationUploadReadResult> {
  const maxFiles = options.maxFiles ?? CONVERSATION_UPLOAD_FILE_LIMIT;
  const maxJsonlBytes = options.maxJsonlBytes ?? CONVERSATION_UPLOAD_JSONL_BYTES;
  const maxStructuredFileBytes = options.maxStructuredFileBytes ?? CONVERSATION_UPLOAD_STRUCTURED_FILE_BYTES;
  const maxTotalBytes = options.maxTotalBytes ?? CONVERSATION_UPLOAD_TOTAL_BYTES;
  if (files.length > maxFiles) {
    throw new Error(`一次最多导入 ${maxFiles} 个文件`);
  }
  const indexFile = files.find((file) => /^(?:session_index|history)\.jsonl$/iu.test(file.name));
  if (indexFile) {
    throw new Error(
      `${indexFile.name} 只是 Codex 索引，不含完整对话；请选择 .codex/sessions/日期目录中的 rollout-*.jsonl`,
    );
  }

  const planned = files.map((file) => {
    const isJsonl = /\.jsonl$/iu.test(file.name);
    if (!isJsonl && file.size > maxStructuredFileBytes) {
      throw new Error(
        `完整 JSON、Markdown 或文本文件请控制在 ${Math.round(maxStructuredFileBytes / 1024 / 1024)} MiB 以内；Codex 会话请直接选择 .jsonl 文件`,
      );
    }
    return {
      file,
      isJsonl,
      effectiveSize: isJsonl ? Math.min(file.size, maxJsonlBytes) : file.size,
      truncated: isJsonl && file.size > maxJsonlBytes,
    };
  });
  const plannedBytes = planned.reduce((total, item) => total + item.effectiveSize, 0);
  if (plannedBytes > maxTotalBytes) {
    throw new Error(
      `本次预计读取 ${Math.ceil(plannedBytes / 1024 / 1024)} MiB，超过 ${Math.round(maxTotalBytes / 1024 / 1024)} MiB 上限；请减少文件数量或改为选择会话目录`,
    );
  }

  const inputs: ConversationSourceInput[] = [];
  let totalReadBytes = 0;
  let truncatedFiles = 0;
  for (const item of planned) {
    if (!shouldContinue()) return { inputs: [], totalReadBytes: 0, truncatedFiles: 0, warnings: [] };
    let text = "";
    if (item.truncated) {
      const start = Math.max(0, item.file.size - item.effectiveSize);
      text = await item.file.slice(start).text();
      const firstNewline = text.indexOf("\n");
      text = firstNewline >= 0 ? text.slice(firstNewline + 1) : "";
      truncatedFiles += 1;
    } else {
      text = await item.file.slice(0, item.effectiveSize).text();
    }
    if (!text.trim() || text.includes("\u0000")) {
      throw new Error(`${item.file.name} 没有可读取的文本内容`);
    }
    const readBytes = new TextEncoder().encode(text).byteLength;
    totalReadBytes += readBytes;
    inputs.push({
      name: item.file.name,
      text,
      size: readBytes,
      type: item.file.type,
      analysisKind: "conversation",
    });
  }

  const warnings = truncatedFiles > 0
    ? [`${truncatedFiles} 个大型 Codex JSONL 仅解析了最近 ${Math.round(maxJsonlBytes / 1024 / 1024)} MiB`]
    : [];
  return { inputs, totalReadBytes, truncatedFiles, warnings };
}
