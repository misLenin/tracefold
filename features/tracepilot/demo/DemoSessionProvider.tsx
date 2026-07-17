"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useState,
  type ReactNode,
} from "react";
import { reviewCases, sources } from "../../../lib/tracepilot/fixture";
import type {
  AnalysisStage,
  DemoAction,
  DemoState,
  ExportRecord,
  FindingDisposition,
  ReviewDecision,
} from "../../../lib/tracepilot/domain";
import { isAiProjectOverview } from "../../../lib/tracepilot/llm-contract";

const STORAGE_KEY = "tracepilot-v2-demo-state";

export const initialDemoState: DemoState = {
  selectedSourceIds: sources.map((source) => source.id),
  scopeConfirmed: false,
  analysisStage: "idle",
  reviewDecisions: {},
  currentSnapshotId: "draft-1",
  exportHistory: [],
  importedAnalysis: null,
  findingDispositions: {},
  includeUnreviewedNextSteps: true,
};

const analysisStages = new Set<AnalysisStage>([
  "idle",
  "reading",
  "reconstructing",
  "detecting",
  "validating",
  "review_ready",
]);

const importedFindingKinds = new Set(["decision", "open_loop", "abandoned", "error"]);
const importedFindingRoles = new Set(["human", "assistant", "system", "unknown"]);
const importedFindingConfidences = new Set(["explicit", "possible"]);
const importModes = new Set(["conversation", "project"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isOptionalNonNegativeInteger(value: unknown) {
  return value === undefined || isNonNegativeInteger(value);
}

function isImportedFinding(value: unknown) {
  if (!isRecord(value)) return false;
  return isNonEmptyString(value.id)
    && isNonEmptyString(value.title)
    && isNonEmptyString(value.excerpt)
    && isNonEmptyString(value.source)
    && typeof value.kind === "string"
    && importedFindingKinds.has(value.kind)
    && typeof value.role === "string"
    && importedFindingRoles.has(value.role)
    && typeof value.confidence === "string"
    && importedFindingConfidences.has(value.confidence);
}

function isImportedModule(value: unknown) {
  if (!isRecord(value)) return false;
  return isNonEmptyString(value.id)
    && isNonEmptyString(value.title)
    && isNonEmptyString(value.source);
}

export function isImportedAnalysis(value: unknown): value is NonNullable<DemoState["importedAnalysis"]> {
  if (!isRecord(value)) return false;
  if (!isRecord(value.counts)) return false;
  const counts = value.counts;
  return isNonEmptyString(value.id)
    && value.schemaVersion === 2
    && value.parserVersion === "local-rules-v1"
    && (value.importMode === undefined || typeof value.importMode === "string" && importModes.has(value.importMode))
    && isNonEmptyString(value.generatedAt)
    && !Number.isNaN(Date.parse(value.generatedAt))
    && isNonEmptyString(value.projectTitle)
    && isNonEmptyString(value.sourceLabel)
    && Array.isArray(value.sourceFiles)
    && value.sourceFiles.every(isNonEmptyString)
    && isNonNegativeInteger(value.fileCount)
    && isNonNegativeInteger(value.totalBytes)
    && isOptionalNonNegativeInteger(value.excludedFiles)
    && isOptionalNonNegativeInteger(value.excludedDirectories)
    && isOptionalNonNegativeInteger(value.truncatedFiles)
    && isNonEmptyString(value.formatLabel)
    && isNonNegativeInteger(value.conversationCount)
    && isNonNegativeInteger(value.messageCount)
    && isNonNegativeInteger(value.humanMessageCount)
    && isNonNegativeInteger(value.assistantMessageCount)
    && [...importedFindingKinds].every((kind) => isNonNegativeInteger(counts[kind]))
    && Array.isArray(value.findings)
    && value.findings.every(isImportedFinding)
    && Array.isArray(value.modules)
    && value.modules.every(isImportedModule)
    && Array.isArray(value.warnings)
    && value.warnings.every((warning) => typeof warning === "string")
    && (value.aiOverview === undefined || isAiProjectOverview(value.aiOverview));
}

export function normalizeHydratedState(value: unknown): DemoState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return initialDemoState;
  const stored = value as Partial<DemoState>;
  const reviewDecisions = stored.reviewDecisions && typeof stored.reviewDecisions === "object" && !Array.isArray(stored.reviewDecisions)
    ? stored.reviewDecisions
    : {};
  const findingDispositions = stored.findingDispositions
    && typeof stored.findingDispositions === "object"
    && !Array.isArray(stored.findingDispositions)
    ? Object.fromEntries(Object.entries(stored.findingDispositions).filter((entry): entry is [string, FindingDisposition] => (
        entry[1] === "kept" || entry[1] === "ignored"
      )))
    : {};
  return {
    selectedSourceIds: Array.isArray(stored.selectedSourceIds)
      ? stored.selectedSourceIds.filter((item): item is string => typeof item === "string")
      : initialDemoState.selectedSourceIds,
    scopeConfirmed: stored.scopeConfirmed === true,
    analysisStage: analysisStages.has(stored.analysisStage as AnalysisStage) ? stored.analysisStage as AnalysisStage : "idle",
    reviewDecisions,
    currentSnapshotId: stored.currentSnapshotId === "snapshot-v2" ? "snapshot-v2" : "draft-1",
    exportHistory: Array.isArray(stored.exportHistory) ? stored.exportHistory : [],
    importedAnalysis: isImportedAnalysis(stored.importedAnalysis) ? stored.importedAnalysis : null,
    findingDispositions,
    includeUnreviewedNextSteps: stored.includeUnreviewedNextSteps !== false,
  };
}

function reducer(state: DemoState, action: DemoAction): DemoState {
  switch (action.type) {
    case "TOGGLE_SOURCE": {
      const selected = state.selectedSourceIds.includes(action.sourceId);
      return {
        ...state,
        selectedSourceIds: selected
          ? state.selectedSourceIds.filter((id) => id !== action.sourceId)
          : [...state.selectedSourceIds, action.sourceId],
      };
    }
    case "CONFIRM_SCOPE":
      return { ...state, scopeConfirmed: true };
    case "SET_ANALYSIS_STAGE":
      return { ...state, analysisStage: action.stage };
    case "RESOLVE_REVIEW":
      return {
        ...state,
        reviewDecisions: {
          ...state.reviewDecisions,
          [action.caseId]: action.decision,
        },
      };
    case "PUBLISH_SNAPSHOT":
      return {
        ...state,
        currentSnapshotId: "snapshot-v2",
        analysisStage: "review_ready",
      };
    case "RECORD_EXPORT":
      return { ...state, exportHistory: [action.record, ...state.exportHistory] };
    case "SET_IMPORT_ANALYSIS":
      return {
        ...state,
        importedAnalysis: action.analysis,
        scopeConfirmed: false,
        analysisStage: "idle",
        reviewDecisions: {},
        findingDispositions: {},
        includeUnreviewedNextSteps: true,
        currentSnapshotId: "draft-1",
      };
    case "SET_FINDING_DISPOSITION": {
      const findingDispositions = { ...state.findingDispositions };
      if (action.disposition) findingDispositions[action.findingId] = action.disposition;
      else delete findingDispositions[action.findingId];
      return { ...state, findingDispositions };
    }
    case "SET_FINDING_DISPOSITIONS": {
      const findingDispositions = { ...state.findingDispositions };
      action.findingIds.forEach((findingId) => {
        if (action.disposition) findingDispositions[findingId] = action.disposition;
        else delete findingDispositions[findingId];
      });
      return { ...state, findingDispositions };
    }
    case "SET_INCLUDE_UNREVIEWED_NEXT_STEPS":
      return { ...state, includeUnreviewedNextSteps: action.include };
    case "HYDRATE":
      return normalizeHydratedState(action.state);
    case "RESET_DEMO":
      return initialDemoState;
    default:
      return state;
  }
}

interface DemoSessionValue {
  state: DemoState;
  hydrated: boolean;
  resolvedCount: number;
  allReviewsResolved: boolean;
  toggleSource: (sourceId: string) => void;
  confirmScope: () => void;
  setAnalysisStage: (stage: AnalysisStage) => void;
  resolveReview: (caseId: string, decision: ReviewDecision) => void;
  applyRecommendedReviews: () => void;
  publishSnapshot: () => void;
  recordExport: (record: ExportRecord) => void;
  setImportAnalysis: (analysis: DemoState["importedAnalysis"]) => void;
  setFindingDisposition: (findingId: string, disposition: FindingDisposition | null) => void;
  setFindingDispositions: (findingIds: string[], disposition: FindingDisposition | null) => void;
  setIncludeUnreviewedNextSteps: (include: boolean) => void;
  resetDemo: () => void;
}

const DemoSessionContext = createContext<DemoSessionValue | null>(null);

export function DemoSessionProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialDemoState);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const stored = window.sessionStorage.getItem(STORAGE_KEY);
      if (stored) {
        dispatch({ type: "HYDRATE", state: JSON.parse(stored) });
      }
    } catch {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (hydrated) {
      try {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // The demo remains usable even when browser storage is unavailable.
      }
    }
  }, [hydrated, state]);

  const resolvedCount = Object.keys(state.reviewDecisions).length;
  const allReviewsResolved = resolvedCount === reviewCases.length;

  const applyRecommendedReviews = useCallback(() => {
    reviewCases.forEach((reviewCase) => {
      dispatch({
        type: "RESOLVE_REVIEW",
        caseId: reviewCase.id,
        decision: {
          resolution: reviewCase.recommendedResolution,
          label: reviewCase.recommendedLabel,
          confirmation: reviewCase.confirmation,
        },
      });
    });
  }, []);

  const value = useMemo<DemoSessionValue>(
    () => ({
      state,
      hydrated,
      resolvedCount,
      allReviewsResolved,
      toggleSource: (sourceId) => dispatch({ type: "TOGGLE_SOURCE", sourceId }),
      confirmScope: () => dispatch({ type: "CONFIRM_SCOPE" }),
      setAnalysisStage: (stage) => dispatch({ type: "SET_ANALYSIS_STAGE", stage }),
      resolveReview: (caseId, decision) => dispatch({ type: "RESOLVE_REVIEW", caseId, decision }),
      applyRecommendedReviews,
      publishSnapshot: () => dispatch({ type: "PUBLISH_SNAPSHOT" }),
      recordExport: (record) => dispatch({ type: "RECORD_EXPORT", record }),
      setImportAnalysis: (analysis) => dispatch({ type: "SET_IMPORT_ANALYSIS", analysis }),
      setFindingDisposition: (findingId, disposition) => dispatch({ type: "SET_FINDING_DISPOSITION", findingId, disposition }),
      setFindingDispositions: (findingIds, disposition) => dispatch({ type: "SET_FINDING_DISPOSITIONS", findingIds, disposition }),
      setIncludeUnreviewedNextSteps: (include) => dispatch({ type: "SET_INCLUDE_UNREVIEWED_NEXT_STEPS", include }),
      resetDemo: () => dispatch({ type: "RESET_DEMO" }),
    }),
    [allReviewsResolved, applyRecommendedReviews, hydrated, resolvedCount, state],
  );

  return <DemoSessionContext.Provider value={value}>{children}</DemoSessionContext.Provider>;
}

export function useDemoSession() {
  const context = useContext(DemoSessionContext);
  if (!context) {
    throw new Error("useDemoSession must be used inside DemoSessionProvider");
  }
  return context;
}
