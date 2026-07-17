import type {
  AiProjectOverview,
  ImportedProjectAnalysis,
} from "./domain";

export interface LlmEnrichmentPayload {
  projectTitle: string;
  importMode: "conversation" | "project";
  counts: ImportedProjectAnalysis["counts"];
  modules: string[];
  findings: Array<{
    id: string;
    kind: string;
    excerpt: string;
  }>;
}

const findingKinds = ["decision", "open_loop", "abandoned", "error"] as const;

function boundedText(value: unknown, maximum: number) {
  return typeof value === "string"
    ? value.replace(/\u0000/g, "").replace(/\s+/gu, " ").trim().slice(0, maximum)
    : "";
}

function projectionText(value: unknown, maximum: number) {
  if (typeof value !== "string") return "";
  return value
    .replace(/\u0000/g, "")
    .slice(0, maximum * 8)
    .replace(/-----BEGIN [^-]+ PRIVATE KEY-----[\s\S]*?(?:-----END [^-]+ PRIVATE KEY-----|$)/giu, "[已脱敏私钥]")
    .replace(/\b(?:sk-(?:proj-)?[a-z0-9_-]{16,}|ghp_[a-z0-9]{20,}|github_pat_[a-z0-9_]{20,}|glpat-[a-z0-9_-]{20,}|npm_[a-z0-9]{30,}|xox[baprs]-[a-z0-9-]{20,})(?![a-z0-9_-])/giu, "[已脱敏凭据]")
    .replace(/\bBearer\s+[a-z0-9._~+/-]{12,}(?![a-z0-9._~+/-])/giu, "Bearer [已脱敏凭据]")
    .replace(/((?:["']?\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|token|client[_-]?secret|secret|password|passwd|pwd)\b["']?)\s*[:=]\s*)(["']?)[^\s"',;]{6,}/giu, "$1$2[已脱敏凭据]")
    .replace(/\b[a-z]:[\\/][^\s"'<>|]+/giu, "[路径已省略]")
    .replace(/\/(?:Users|home)\/[^\s"'<>|]+/gu, "[路径已省略]")
    .replace(/\b(?:\.{1,2}[\\/]|[a-z0-9_.-]+[\\/])(?:[a-z0-9_.@-]+[\\/])*[a-z0-9_.@-]+\b/giu, "[路径已省略]")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, maximum);
}

function isBoundedText(value: unknown, maximum: number) {
  return typeof value === "string"
    && value.length <= maximum
    && value.replace(/\u0000/g, "").trim().length > 0;
}

function boundedStringArray(value: unknown, maximumItems: number, maximumLength: number) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => boundedText(item, maximumLength))
    .filter(Boolean)
    .slice(0, maximumItems);
}

export function isAiProjectOverview(value: unknown): value is AiProjectOverview {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return isBoundedText(candidate.headline, 80)
    && isBoundedText(candidate.summary, 420)
    && Array.isArray(candidate.nextSteps)
    && candidate.nextSteps.length >= 1
    && candidate.nextSteps.length <= 3
    && candidate.nextSteps.every((item) => isBoundedText(item, 100))
    && Array.isArray(candidate.keyThemes)
    && candidate.keyThemes.length >= 1
    && candidate.keyThemes.length <= 6
    && candidate.keyThemes.every((item) => isBoundedText(item, 48))
    && typeof candidate.generatedAt === "string"
    && !Number.isNaN(Date.parse(candidate.generatedAt));
}

export function normalizeAiProjectOverview(value: unknown): AiProjectOverview | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  const overview: AiProjectOverview = {
    headline: boundedText(candidate.headline, 80),
    summary: boundedText(candidate.summary, 420),
    nextSteps: boundedStringArray(candidate.nextSteps, 3, 100),
    keyThemes: boundedStringArray(candidate.keyThemes, 6, 48),
    generatedAt: new Date().toISOString(),
  };
  return isAiProjectOverview(overview) ? overview : null;
}

export function buildLlmEnrichmentPayload(analysis: ImportedProjectAnalysis): LlmEnrichmentPayload {
  return {
    projectTitle: projectionText(analysis.projectTitle, 80),
    importMode: analysis.importMode === "project" ? "project" : "conversation",
    counts: {
      decision: analysis.counts.decision,
      open_loop: analysis.counts.open_loop,
      abandoned: analysis.counts.abandoned,
      error: analysis.counts.error,
    },
    modules: analysis.modules
      .map((module) => projectionText(module.title, 64))
      .filter(Boolean)
      .slice(0, 16),
    findings: analysis.findings.slice(0, 32).map((finding) => ({
      id: boundedText(finding.id, 64),
      kind: finding.kind,
      excerpt: projectionText(finding.excerpt, 280),
    })),
  };
}

export function parseLlmEnrichmentPayload(value: unknown): LlmEnrichmentPayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  if (candidate.importMode !== "conversation" && candidate.importMode !== "project") return null;
  if (!candidate.counts || typeof candidate.counts !== "object" || Array.isArray(candidate.counts)) return null;
  const rawCounts = candidate.counts as Record<string, unknown>;
  if (!findingKinds.every((kind) => Number.isInteger(rawCounts[kind]) && Number(rawCounts[kind]) >= 0)) return null;
  if (!Array.isArray(candidate.modules) || candidate.modules.length > 16) return null;
  if (!Array.isArray(candidate.findings) || candidate.findings.length > 32) return null;
  if (!candidate.modules.every((item) => isBoundedText(item, 64))) return null;
  const modules = candidate.modules.map((item) => projectionText(item, 64));
  const findings = candidate.findings.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    if (!isBoundedText(record.id, 64)
      || !isBoundedText(record.kind, 24)
      || !isBoundedText(record.excerpt, 280)) return [];
    const id = boundedText(record.id, 64);
    const kind = boundedText(record.kind, 24);
    const excerpt = projectionText(record.excerpt, 280);
    if (!id || !findingKinds.includes(kind as typeof findingKinds[number]) || !excerpt) return [];
    return [{ id, kind, excerpt }];
  });
  if (findings.length !== candidate.findings.length) return null;
  if (!isBoundedText(candidate.projectTitle, 80)) return null;
  const projectTitle = projectionText(candidate.projectTitle, 80);
  return {
    projectTitle,
    importMode: candidate.importMode,
    counts: {
      decision: Number(rawCounts.decision),
      open_loop: Number(rawCounts.open_loop),
      abandoned: Number(rawCounts.abandoned),
      error: Number(rawCounts.error),
    },
    modules,
    findings,
  };
}
