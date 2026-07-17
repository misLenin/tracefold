export type EvidenceKind =
  | "source_statement"
  | "artifact_fact"
  | "test_verification"
  | "human_confirmation"
  | "ai_inference";

export type TaskStatus =
  | "not_started"
  | "in_progress"
  | "blocked"
  | "completed"
  | "abandoned"
  | "unknown";

export type ReviewResolution = "confirmed" | "amended" | "rejected" | "unknown";

export type AnalysisStage =
  | "idle"
  | "reading"
  | "reconstructing"
  | "detecting"
  | "validating"
  | "review_ready";

export interface SourceDefinition {
  id: string;
  kind: string;
  title: string;
  description: string;
  countLabel: string;
  files: number;
  detail: string;
  tone: "blue" | "teal" | "violet" | "amber" | "slate";
}

export interface ScopeExclusion {
  path: string;
  files: string;
  size: string;
  reason: string;
}

export interface EvidenceItem {
  id: string;
  kind: EvidenceKind;
  statement: string;
  source: string;
}

export interface ReviewCase {
  id: string;
  category: string;
  title: string;
  impact: string;
  draft: string;
  evidence: EvidenceItem[];
  inference: string;
  recommendation: string;
  recommendedResolution: ReviewResolution;
  recommendedLabel: string;
  confirmation: string;
}

export interface ReviewDecision {
  resolution: ReviewResolution;
  label: string;
  confirmation: string;
}

export interface ProjectModule {
  id: string;
  title: string;
  shortTitle: string;
  status: TaskStatus;
  statusLabel: string;
  evidenceLabel: string;
  summary: string;
  why: string[];
  nextAction: string;
  x: number;
  y: number;
}

export interface DecisionEvent {
  id: string;
  step: number;
  time: string;
  actor: string;
  evidenceKind: EvidenceKind;
  title: string;
  statement: string;
  impact: string;
  state: string;
}

export interface OpenLoop {
  id: string;
  title: string;
  owner: string;
  nextAction: string;
}

export interface ExportRecord {
  id: string;
  format: string;
  createdAt: string;
  snapshotId: string;
}

export type ImportFindingKind = "decision" | "open_loop" | "abandoned" | "error";
export type ImportMode = "conversation" | "project";
export type FindingDisposition = "kept" | "ignored";

export interface ImportFinding {
  id: string;
  kind: ImportFindingKind;
  title: string;
  excerpt: string;
  source: string;
  role: "human" | "assistant" | "system" | "unknown";
  confidence: "explicit" | "possible";
}

export interface ImportModuleCandidate {
  id: string;
  title: string;
  source: string;
}

export interface AiProjectOverview {
  headline: string;
  summary: string;
  nextSteps: string[];
  keyThemes: string[];
  generatedAt: string;
}

export interface ImportedProjectAnalysis {
  id: string;
  schemaVersion: 2;
  parserVersion: "local-rules-v1";
  importMode?: ImportMode;
  generatedAt: string;
  projectTitle: string;
  sourceLabel: string;
  sourceFiles: string[];
  fileCount: number;
  totalBytes: number;
  excludedFiles?: number;
  excludedDirectories?: number;
  truncatedFiles?: number;
  formatLabel: string;
  conversationCount: number;
  messageCount: number;
  humanMessageCount: number;
  assistantMessageCount: number;
  counts: Record<ImportFindingKind, number>;
  findings: ImportFinding[];
  modules: ImportModuleCandidate[];
  warnings: string[];
  aiOverview?: AiProjectOverview;
}

export interface DemoState {
  selectedSourceIds: string[];
  scopeConfirmed: boolean;
  analysisStage: AnalysisStage;
  reviewDecisions: Record<string, ReviewDecision>;
  currentSnapshotId: "draft-1" | "snapshot-v2";
  exportHistory: ExportRecord[];
  importedAnalysis: ImportedProjectAnalysis | null;
  findingDispositions: Record<string, FindingDisposition>;
  includeUnreviewedNextSteps: boolean;
}

export type DemoAction =
  | { type: "TOGGLE_SOURCE"; sourceId: string }
  | { type: "CONFIRM_SCOPE" }
  | { type: "SET_ANALYSIS_STAGE"; stage: AnalysisStage }
  | { type: "RESOLVE_REVIEW"; caseId: string; decision: ReviewDecision }
  | { type: "PUBLISH_SNAPSHOT" }
  | { type: "RECORD_EXPORT"; record: ExportRecord }
  | { type: "SET_IMPORT_ANALYSIS"; analysis: ImportedProjectAnalysis | null }
  | { type: "SET_FINDING_DISPOSITION"; findingId: string; disposition: FindingDisposition | null }
  | { type: "SET_FINDING_DISPOSITIONS"; findingIds: string[]; disposition: FindingDisposition | null }
  | { type: "SET_INCLUDE_UNREVIEWED_NEXT_STEPS"; include: boolean }
  | { type: "RESET_DEMO" }
  | { type: "HYDRATE"; state: unknown };
