import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { lstat, open, readdir, stat } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { analyzeConversationSources } from "../lib/tracepilot/conversation-parser.ts";

const HOST = "127.0.0.1";
const PORT = 8765;
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHED_SCANS = 8;
const MAX_BODY_BYTES = 32 * 1024;
const MAX_ENUMERATED_ENTRIES = 25_000;
const MAX_DISCOVERY_FILES = 2_000;
const MAX_HEAD_BYTES = 64 * 1024;
const MAX_PROJECTS = 100;
const MAX_ANALYSIS_FILES = 8;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_BYTES = 16 * 1024 * 1024;
const ALLOWED_ORIGINS = new Set([
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://[::1]:3000",
]);

const scanCache = new Map();

function randomId(prefix) {
  return `${prefix}_${randomBytes(18).toString("base64url")}`;
}

function publicHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Private-Network": "true",
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "Vary": "Origin, Access-Control-Request-Method, Access-Control-Request-Headers, Access-Control-Request-Private-Network",
    "X-Content-Type-Options": "nosniff",
  };
}

function sendJson(response, status, payload, origin) {
  response.writeHead(status, publicHeaders(origin));
  response.end(JSON.stringify(payload));
}

function sendOptions(response, origin) {
  response.writeHead(204, {
    ...publicHeaders(origin),
    "Access-Control-Allow-Headers": "Content-Type, X-TracePilot-Consent",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "600",
  });
  response.end();
}

async function readJsonBody(request) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      const error = new Error("request body too large");
      error.code = "BODY_TOO_LARGE";
      throw error;
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function isReadableDirectory(path) {
  try {
    const info = await lstat(path);
    return info.isDirectory() && !info.isSymbolicLink();
  } catch {
    return false;
  }
}

function sourceRoots(home) {
  return [
    {
      sourceType: "claude_code",
      directory: join(home, ".claude", "projects"),
      label: "Claude Code",
      archived: false,
    },
    {
      sourceType: "codex",
      directory: join(home, ".codex", "sessions"),
      label: "Codex",
      archived: false,
    },
    {
      sourceType: "codex",
      directory: join(home, ".codex", "archived_sessions"),
      label: "Codex",
      archived: true,
    },
  ];
}

async function availableSourceTypes(home) {
  const available = new Set();
  for (const root of sourceRoots(home)) {
    if (await isReadableDirectory(root.directory)) available.add(root.sourceType);
  }
  return [...available].sort();
}

async function enumerateConversationFiles(home) {
  const roots = [];
  for (const root of sourceRoots(home)) {
    if (await isReadableDirectory(root.directory)) roots.push(root);
  }

  const candidates = [];
  let visitedEntries = 0;
  let partial = false;

  async function enumerateRootGroup(group) {
    const queue = group.map((root) => ({
      ...root,
      current: root.directory,
      entries: null,
      index: 0,
    }));
    const batchSize = 256;

    while (queue.length > 0 && visitedEntries < MAX_ENUMERATED_ENTRIES) {
      const directory = queue.shift();
      if (!directory.entries) {
        try {
          directory.entries = await readdir(directory.current, { withFileTypes: true });
          directory.entries.sort((left, right) => right.name.localeCompare(left.name));
        } catch {
          continue;
        }
      }

      const batch = directory.entries.slice(directory.index, directory.index + batchSize);
      directory.index += batch.length;
      for (const entry of batch) {
        if (visitedEntries >= MAX_ENUMERATED_ENTRIES) {
          partial = true;
          break;
        }
        visitedEntries += 1;
        const absolutePath = join(directory.current, entry.name);
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          queue.push({
            ...directory,
            current: absolutePath,
            entries: null,
            index: 0,
          });
          continue;
        }
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".jsonl")) continue;
        try {
          const info = await stat(absolutePath);
          candidates.push({
            absolutePath,
            name: entry.name,
            sourceType: directory.sourceType,
            sourceLabel: directory.label,
            size: info.size,
            modifiedAt: info.mtimeMs,
          });
        } catch {
          // A session may disappear while Codex or Claude rotates its logs.
        }
      }
      if (directory.index < directory.entries.length && visitedEntries < MAX_ENUMERATED_ENTRIES) {
        queue.push(directory);
      }
    }
    if (queue.length > 0) partial = true;
  }

  await enumerateRootGroup(roots.filter((root) => !root.archived));
  if (visitedEntries < MAX_ENUMERATED_ENTRIES) {
    await enumerateRootGroup(roots.filter((root) => root.archived));
  }

  candidates.sort((left, right) => (
    right.modifiedAt - left.modifiedAt
    || right.name.localeCompare(left.name)
  ));
  if (candidates.length > MAX_DISCOVERY_FILES) partial = true;

  return {
    candidates: candidates.slice(0, MAX_DISCOVERY_FILES),
    candidateCount: candidates.length,
    visitedEntries,
    partial,
  };
}

async function readHead(path, maximumBytes = MAX_HEAD_BYTES) {
  const file = await open(path, "r");
  try {
    const info = await file.stat();
    const length = Math.min(info.size, maximumBytes);
    const buffer = Buffer.allocUnsafe(length);
    const { bytesRead } = await file.read(buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead).toString("utf8");
  } finally {
    await file.close();
  }
}

function decodeJsonString(value) {
  try {
    return JSON.parse(`"${value}"`);
  } catch {
    return undefined;
  }
}

function extractCwdFromHead(text, sourceType) {
  const lines = text.split(/\r?\n/u);
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const record = JSON.parse(line);
      if (sourceType === "claude_code" && typeof record?.cwd === "string") {
        return record.cwd;
      }
      if (
        sourceType === "codex"
        && record?.type === "session_meta"
        && typeof record?.payload?.cwd === "string"
      ) {
        return record.payload.cwd;
      }
    } catch {
      // The last head line can be incomplete; a narrow property fallback follows.
    }
  }
  const match = text.match(/"cwd"\s*:\s*"((?:\\.|[^"\\])*)"/u);
  return match ? decodeJsonString(match[1]) : undefined;
}

function normalizeProjectKey(cwd, file) {
  if (!cwd) return `${file.sourceType}:${dirname(file.absolutePath)}`;
  const normalized = resolve(cwd);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function safeProjectTitle(cwd, home, sourceLabel) {
  if (!cwd) return `${sourceLabel} 项目`;
  const normalizedCwd = resolve(cwd);
  const normalizedHome = resolve(home);
  const comparisonCwd = process.platform === "win32" ? normalizedCwd.toLowerCase() : normalizedCwd;
  const comparisonHome = process.platform === "win32" ? normalizedHome.toLowerCase() : normalizedHome;
  if (comparisonCwd === comparisonHome) return "用户目录项目";
  const title = basename(normalizedCwd).replace(/[\u0000-\u001f\u007f]/gu, "").trim();
  if (!title || title === "." || title === "/" || title === "\\") return `${sourceLabel} 项目`;
  return title.slice(0, 80);
}

async function discoverProjects(home) {
  const scan = await enumerateConversationFiles(home);
  const groups = new Map();

  for (const file of scan.candidates) {
    let cwd;
    try {
      cwd = extractCwdFromHead(await readHead(file.absolutePath), file.sourceType);
    } catch {
      // Unreadable or concurrently rotated session files are omitted.
      continue;
    }
    const key = normalizeProjectKey(cwd, file);
    let group = groups.get(key);
    if (!group) {
      group = {
        title: safeProjectTitle(cwd, home, file.sourceLabel),
        files: [],
        sources: new Set(),
        lastModified: 0,
      };
      groups.set(key, group);
    }
    group.files.push(file);
    group.sources.add(file.sourceType);
    group.lastModified = Math.max(group.lastModified, file.modifiedAt);
  }

  const grouped = [...groups.values()].sort((left, right) => (
    right.lastModified - left.lastModified
    || left.title.localeCompare(right.title)
  ));
  const partial = scan.partial || grouped.length > MAX_PROJECTS;
  const projects = new Map();
  const publicProjects = grouped.slice(0, MAX_PROJECTS).map((group) => {
    const id = randomId("project");
    projects.set(id, group);
    return {
      id,
      title: group.title,
      sources: [...group.sources].sort(),
      sessionCount: group.files.length,
      latestAt: new Date(group.lastModified).toISOString(),
    };
  });

  const warnings = [];
  if (scan.candidateCount > MAX_DISCOVERY_FILES) {
    warnings.push(`仅检查了最新 ${MAX_DISCOVERY_FILES} 个会话文件`);
  }
  if (scan.visitedEntries >= MAX_ENUMERATED_ENTRIES) {
    warnings.push(`目录枚举达到 ${MAX_ENUMERATED_ENTRIES} 项上限`);
  }
  if (grouped.length > MAX_PROJECTS) {
    warnings.push(`仅返回最近 ${MAX_PROJECTS} 个项目`);
  }

  return {
    projects,
    publicProjects,
    partial,
    warnings,
    scannedEntries: scan.visitedEntries,
  };
}

async function readTail(fileRecord, maximumBytes) {
  const file = await open(fileRecord.absolutePath, "r");
  try {
    const current = await file.stat();
    const length = Math.min(current.size, maximumBytes);
    const offset = Math.max(0, current.size - length);
    const buffer = Buffer.allocUnsafe(length);
    const { bytesRead } = await file.read(buffer, 0, length, offset);
    let text = buffer.subarray(0, bytesRead).toString("utf8").replace(/^\uFEFF/u, "");
    let droppedPartialLine = false;
    if (offset > 0) {
      const firstNewline = text.indexOf("\n");
      if (firstNewline >= 0) {
        text = text.slice(firstNewline + 1);
        droppedPartialLine = true;
      } else {
        text = "";
        droppedPartialLine = true;
      }
    }
    return {
      text,
      bytesRead,
      truncated: current.size > bytesRead || droppedPartialLine,
    };
  } finally {
    await file.close();
  }
}

function sanitizePublicString(value, home) {
  const escapedHome = home.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return value
    .replace(new RegExp(escapedHome, process.platform === "win32" ? "giu" : "gu"), "~")
    .replace(/\b[a-z]:\\(?:[^\\/:*?"<>|\r\n]+\\)+[^\\/:*?"<>|\r\n]*/giu, "[本地路径]")
    .replace(/\\\\[^\\\s]+\\[^\r\n"'<>]*/gu, "[本地路径]")
    .replace(/\/(?:Users|home)\/[^/\s]+(?:\/[^\s"'<>]*)?/gu, "[本地路径]");
}

function sanitizePublicValue(value, home) {
  if (typeof value === "string") return sanitizePublicString(value, home);
  if (Array.isArray(value)) return value.map((item) => sanitizePublicValue(item, home));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, sanitizePublicValue(item, home)]),
    );
  }
  return value;
}

async function analyzeProject(project, home, inheritedWarnings = []) {
  const selected = [...project.files]
    .sort((left, right) => right.modifiedAt - left.modifiedAt)
    .slice(0, MAX_ANALYSIS_FILES);
  const sources = [];
  const warnings = [...inheritedWarnings];
  let remainingBytes = MAX_TOTAL_BYTES;
  let remainingFiles = selected.length;
  let truncatedFiles = 0;

  for (const file of selected) {
    const fairShare = remainingFiles > 0 ? Math.floor(remainingBytes / remainingFiles) : 0;
    const allowance = Math.min(MAX_FILE_BYTES, file.size, fairShare);
    remainingFiles -= 1;
    if (allowance <= 0) continue;
    try {
      const result = await readTail(file, allowance);
      remainingBytes -= result.bytesRead;
      if (result.truncated) truncatedFiles += 1;
      if (!result.text.trim()) continue;
      sources.push({
        name: `${file.sourceLabel}/${file.name}`,
        text: result.text,
        size: Buffer.byteLength(result.text),
        type: "application/x-ndjson",
        analysisKind: "conversation",
      });
    } catch {
      warnings.push(`有 ${file.sourceLabel} 会话在读取时发生变化，已跳过`);
    }
  }

  if (project.files.length > MAX_ANALYSIS_FILES) {
    warnings.push(`仅分析了该项目最近 ${MAX_ANALYSIS_FILES} 个会话文件`);
  }
  if (truncatedFiles > 0) {
    warnings.push(`${truncatedFiles} 个会话文件仅分析了尾部内容`);
  }
  if (sources.length === 0) {
    const error = new Error("no readable sessions");
    error.code = "NO_READABLE_SESSIONS";
    throw error;
  }

  const analysis = analyzeConversationSources(sources, {
    mode: "conversation",
    rootName: project.title,
    excludedFiles: Math.max(0, project.files.length - sources.length),
    truncatedFiles,
    warnings,
  });
  analysis.id = `import-${randomBytes(18).toString("base64url")}`;
  return sanitizePublicValue(analysis, home);
}

function cleanupCache() {
  const now = Date.now();
  for (const [scanId, entry] of scanCache) {
    if (entry.expiresAt <= now) scanCache.delete(scanId);
  }
}

function storeScan(scanId, value) {
  cleanupCache();
  while (scanCache.size >= MAX_CACHED_SCANS) {
    const oldestScanId = scanCache.keys().next().value;
    if (typeof oldestScanId !== "string") break;
    scanCache.delete(oldestScanId);
  }
  scanCache.set(scanId, value);
}

function requireConsent(request, response, origin) {
  if (request.headers["x-tracepilot-consent"] !== "1") {
    sendJson(response, 403, { error: "consent_header_required" }, origin);
    return false;
  }
  return true;
}

export function createCompanionServer({ home = homedir() } = {}) {
  return createServer(async (request, response) => {
    const origin = request.headers.origin;
    if (typeof origin !== "string" || !ALLOWED_ORIGINS.has(origin)) {
      response.writeHead(403, {
        "Cache-Control": "no-store",
        "Content-Type": "application/json; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
      });
      response.end(JSON.stringify({ error: "origin_not_allowed" }));
      return;
    }

    if (request.method === "OPTIONS") {
      sendOptions(response, origin);
      return;
    }

    const url = new URL(request.url ?? "/", `http://${HOST}:${PORT}`);
    cleanupCache();

    if (request.method === "GET" && url.pathname === "/v1/health") {
      sendJson(response, 200, {
        status: "ok",
        sources: await availableSourceTypes(home),
      }, origin);
      return;
    }

    if (request.method === "POST" && url.pathname === "/v1/discover") {
      if (!requireConsent(request, response, origin)) return;
      let body;
      try {
        body = await readJsonBody(request);
      } catch (error) {
        sendJson(response, error?.code === "BODY_TOO_LARGE" ? 413 : 400, { error: "invalid_json" }, origin);
        return;
      }
      if (body?.confirmed !== true) {
        sendJson(response, 400, { error: "confirmation_required" }, origin);
        return;
      }

      try {
        const discovery = await discoverProjects(home);
        const scanId = randomId("scan");
        storeScan(scanId, {
          expiresAt: Date.now() + CACHE_TTL_MS,
          projects: discovery.projects,
          partial: discovery.partial,
          warnings: discovery.warnings,
        });
        sendJson(response, 200, {
          scanId,
          projects: discovery.publicProjects,
          partial: discovery.partial,
          warnings: discovery.warnings,
          scannedEntries: discovery.scannedEntries,
          expiresInSeconds: Math.floor(CACHE_TTL_MS / 1000),
        }, origin);
      } catch {
        sendJson(response, 500, { error: "discovery_failed" }, origin);
      }
      return;
    }

    if (request.method === "POST" && url.pathname === "/v1/analyze") {
      if (!requireConsent(request, response, origin)) return;
      let body;
      try {
        body = await readJsonBody(request);
      } catch (error) {
        sendJson(response, error?.code === "BODY_TOO_LARGE" ? 413 : 400, { error: "invalid_json" }, origin);
        return;
      }
      if (body?.confirmed !== true) {
        sendJson(response, 400, { error: "confirmation_required" }, origin);
        return;
      }
      if (typeof body.scanId !== "string" || typeof body.projectId !== "string") {
        sendJson(response, 400, { error: "invalid_selection" }, origin);
        return;
      }
      const cached = scanCache.get(body.scanId);
      if (!cached || cached.expiresAt <= Date.now()) {
        scanCache.delete(body.scanId);
        sendJson(response, 410, { error: "scan_expired" }, origin);
        return;
      }
      const project = cached.projects.get(body.projectId);
      if (!project) {
        sendJson(response, 404, { error: "project_not_found" }, origin);
        return;
      }
      try {
        const analysis = await analyzeProject(project, home, cached.warnings);
        sendJson(response, 200, analysis, origin);
      } catch (error) {
        const status = error?.code === "NO_READABLE_SESSIONS" ? 422 : 500;
        const code = error?.code === "NO_READABLE_SESSIONS" ? "no_readable_sessions" : "analysis_failed";
        sendJson(response, status, { error: code }, origin);
      }
      return;
    }

    sendJson(response, 404, { error: "not_found" }, origin);
  });
}

export async function startCompanionServer({ home = homedir(), host = HOST, port = PORT } = {}) {
  const server = createCompanionServer({ home });
  await new Promise((resolveListen, rejectListen) => {
    const onError = (error) => {
      server.off("listening", onListening);
      rejectListen(error);
    };
    const onListening = () => {
      server.off("error", onError);
      resolveListen();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
  return server;
}

const entryUrl = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === entryUrl) {
  try {
    const server = await startCompanionServer();
    console.log(`Tracefold Companion listening on http://${HOST}:${PORT}`);
    const close = () => {
      server.close(() => process.exit(0));
    };
    process.once("SIGINT", close);
    process.once("SIGTERM", close);
  } catch (error) {
    if (error?.code === "EADDRINUSE") {
      console.error(`Tracefold Companion could not start: ${HOST}:${PORT} is already in use.`);
    } else {
      console.error("Tracefold Companion could not start.");
    }
    process.exit(1);
  }
}
