import type { BoardQuery } from "./job-boards/types";
import type { CraftPartial } from "./types";

export const WORK_JOB_TYPES = [
  "parse_url",
  "parse_resume",
  "analyze_job",
  "import_job",
  "craft",
  "refresh_jobs",
  "discover_board",
  "crawl_board",
  "score_board",
  "crawl_interview",
] as const;

export type WorkJobType = (typeof WORK_JOB_TYPES)[number];

/** Higher runs first. Manual job import and resume craft always outrank board crawls. */
export function workPriority(type: WorkJobType): number {
  switch (type) {
    case "parse_url":
    case "parse_resume":
    case "analyze_job":
    case "import_job":
    case "craft":
      return 100;
    default:
      return 0;
  }
}

export type WorkJobStatus = "queued" | "running" | "succeeded" | "failed";

export type WorkProgress = {
  step: string;
  percent?: number;
};

export type ParseUrlPayload = { url: string };

export type ParseResumePayload = {
  text: string;
  modelId?: string;
  kind: "upload" | "paste";
  filename?: string;
  mimeType?: string;
};

export type AnalyzeJobPayload = {
  text: string;
  modelId?: string;
  sourceUrl?: string;
};

/** Parse a posting and save it as a job. Used by MCP, which has no editor to review the fields in. */
export type ImportJobPayload = { url: string } | { text: string };

export type RefreshJobsPayload = {
  jobIds?: string[];
  nextIndex?: number;
};

export type DiscoverBoardPayload = { boardId: string };

export type CrawlBoardPayload = {
  boardId: string;
  query: BoardQuery;
  profileId?: string;
  /** Set when a crawl paused so a job import or resume craft could run. */
  resumeScoring?: boolean;
};

export type ScoreBoardPayload = {
  boardId: string;
  profileId: string;
  resumeScoring?: boolean;
};

export type CrawlInterviewPayload = { digestId: string };

export type CraftPayload = {
  profileId: string;
  jobId: string;
  generatorModelId: string;
  judgeModelId: string;
  options?: {
    autoRefine?: boolean;
    threshold?: number;
    maxRounds?: number;
  };
};

/** The payload each job type carries. Adding a job type without one is a compile error. */
export type WorkPayloads = {
  parse_url: ParseUrlPayload;
  parse_resume: ParseResumePayload;
  analyze_job: AnalyzeJobPayload;
  import_job: ImportJobPayload;
  craft: CraftPayload;
  refresh_jobs: RefreshJobsPayload;
  discover_board: DiscoverBoardPayload;
  crawl_board: CrawlBoardPayload;
  score_board: ScoreBoardPayload;
  crawl_interview: CrawlInterviewPayload;
};

/** A job type paired with its own payload, so checking `type` narrows `payload`. */
export type WorkInput = {
  [T in WorkJobType]: { type: T; payload: WorkPayloads[T] };
}[WorkJobType];

export type PublicWorkJob = {
  id: string;
  type: WorkJobType;
  status: WorkJobStatus;
  progress?: WorkProgress;
  /** Craft jobs only: the rounds finished so far, while the job runs. */
  partial?: CraftPartial;
  result?: unknown;
  error?: string;
  workerOnlineHint?: string;
};
