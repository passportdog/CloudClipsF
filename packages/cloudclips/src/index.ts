/**
 * CloudClips — the project layer over HyperFrames.
 *
 * CloudClips owns project identity, the source footage and its transcript, the
 * save/reopen lifecycle, the origin-tagged edit log, the guardrails, and export
 * orchestration. HyperFrames owns the composition itself. See STAGE_1_NOTES.md
 * for the boundary and the reasoning behind it.
 */

export {
  createProject,
  openProject,
  compositionDigest,
  ORIGIN_AGENT,
  ORIGIN_USER,
  PROJECT_FILE,
} from "./project.js";
export type {
  CreateProjectInput,
  ExportRecord,
  HistoryRecord,
  NormalizationRecord,
  ProjectRecord,
  ProjectSession,
} from "./project.js";

export { parseTranscript, tokenize, SPOKEN_NUMBERS } from "./transcript.js";
export type { Transcript, TranscriptOptions, TranscriptWord } from "./transcript.js";

export {
  traceTimeline,
  tracesEqual,
  traceDiff,
  extractTimelineScript,
  TimelineTraceError,
} from "./timeline/trace.js";
export type { TimelineTrace, TracedCall, TracedTween } from "./timeline/trace.js";
export { flattenTimeline, buildFlatScript } from "./timeline/flatten.js";
export type { FlattenResult, FlattenSuccess, FlattenRefusal } from "./timeline/flatten.js";
export { analyzeFunctionSource } from "./timeline/fnSafety.js";

export { measureGeometry, capturePreviewFrames } from "./measure/geometry.js";
export type { FrameGeometry, MeasuredElement, MeasureOptions, Rect } from "./measure/geometry.js";

export { validateComposition, validateContext, buildValidationContext } from "./validate/index.js";
export { defaultSampleTimes } from "./validate/sampling.js";
export type {
  ClipInfo,
  Finding,
  RecordedException,
  RuleId,
  Severity,
  TextItem,
  ValidationContext,
  ValidationReport,
} from "./validate/index.js";

export { planRevision, applyRevision } from "./director/index.js";
export type {
  RevisionIntent,
  RevisionPlan,
  RevisionProblem,
  RevisionRequest,
  RevisionResult,
} from "./director/index.js";

export { runCriticCycle, formatCriticCycle } from "./critic.js";
export type { AppliedCorrection, CriticCycleResult, CriticOptions } from "./critic.js";

export { compareAtTimestamps, diffFrameAt, extractRawFrame } from "./compare/frameDiff.js";
export type { ComparisonVerdict, FrameDiff } from "./compare/frameDiff.js";

export { estimateTokens, buildRevisionContext, buildGenerationContext } from "./tokens.js";
export type { TokenBreakdown, TokenLedgerEntry } from "./tokens.js";
