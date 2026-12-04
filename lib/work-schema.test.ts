import { describe, expect, it } from "vitest";
import { workInputSchema } from "./work-schema";
import { WORK_JOB_TYPES, type WorkPayloads } from "./work-types";

const full: { [T in keyof WorkPayloads]: Required<WorkPayloads[T]> } = {
  parse_url: { url: "https://example.com/job" },
  parse_resume: { text: "resume", modelId: "m", kind: "upload", filename: "cv.pdf", mimeType: "application/pdf" },
  analyze_job: { text: "job", modelId: "m", sourceUrl: "https://example.com/job" },
  import_job: { url: "https://example.com/job" },
  craft: {
    profileId: "p",
    jobId: "j",
    generatorModelId: "g",
    judgeModelId: "h",
    options: { autoRefine: true, threshold: 85, maxRounds: 3 },
  },
  refresh_jobs: { jobIds: ["j"], nextIndex: 0 },
  discover_board: { boardId: "b" },
  crawl_board: {
    boardId: "b",
    query: { selections: { team: ["x"] }, maxJobs: 20, postedWithinDays: 7, role: "engineer", levels: ["senior"] },
    profileId: "p",
    resumeScoring: true,
  },
  score_board: { boardId: "b", profileId: "p", resumeScoring: true },
  crawl_interview: { digestId: "d" },
};

describe("workInputSchema", () => {
  it.each(WORK_JOB_TYPES)("keeps every field of a %s payload", (type) => {
    const input = { type, payload: full[type] };
    expect(workInputSchema.parse(input)).toEqual(input);
  });

  it("accepts pasted text for an import, but not text and a URL together", () => {
    const parse = (payload: unknown) => workInputSchema.safeParse({ type: "import_job", payload }).success;
    expect(parse({ text: "job" })).toBe(true);
    expect(parse({ text: "job", url: "https://example.com/job" })).toBe(false);
  });

  it("accepts the empty refresh request the jobs page sends", () => {
    expect(workInputSchema.safeParse({ type: "refresh_jobs", payload: {} }).success).toBe(true);
  });

  it("rejects a payload that belongs to another job type", () => {
    expect(workInputSchema.safeParse({ type: "craft", payload: full.parse_url }).success).toBe(false);
  });

  it("rejects a missing payload and an unknown type", () => {
    expect(workInputSchema.safeParse({ type: "parse_url" }).success).toBe(false);
    expect(workInputSchema.safeParse({ type: "nope", payload: {} }).success).toBe(false);
  });
});
