import { z } from "zod";
import { JOB_LEVELS } from "./job-boards/types";
import type { WorkInput } from "./work-types";

const id = z.string().min(1);

const boardQuerySchema = z.object({
  selections: z.record(z.string(), z.array(z.string())),
  maxJobs: z.number().int().min(1).max(200),
  postedWithinDays: z.number().optional(),
  role: z.enum(["engineer", "other"]).optional(),
  levels: z.array(z.enum(JOB_LEVELS)).optional(),
});

/** Checks jobs posted to /api/work, where the payload comes straight from the browser. */
export const workInputSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("parse_url"), payload: z.object({ url: z.string().min(1) }) }),
  z.object({
    type: z.literal("parse_resume"),
    payload: z.object({
      text: z.string().min(1),
      modelId: z.string().optional(),
      kind: z.enum(["upload", "paste"]),
      filename: z.string().optional(),
      mimeType: z.string().optional(),
    }),
  }),
  z.object({
    type: z.literal("analyze_job"),
    payload: z.object({
      text: z.string().min(1),
      modelId: z.string().optional(),
      sourceUrl: z.string().optional(),
    }),
  }),
  z.object({
    type: z.literal("import_job"),
    payload: z.union([
      z.strictObject({ url: z.string().min(1) }),
      z.strictObject({ text: z.string().min(1) }),
    ]),
  }),
  z.object({
    type: z.literal("craft"),
    payload: z.object({
      profileId: id,
      jobId: id,
      generatorModelId: id,
      judgeModelId: id,
      options: z
        .object({
          autoRefine: z.boolean().optional(),
          threshold: z.number().min(60).max(99).optional(),
          maxRounds: z.number().min(1).max(5).optional(),
        })
        .optional(),
    }),
  }),
  z.object({
    type: z.literal("refresh_jobs"),
    payload: z.object({
      jobIds: z.array(id).optional(),
      nextIndex: z.number().int().min(0).optional(),
    }),
  }),
  z.object({ type: z.literal("discover_board"), payload: z.object({ boardId: id }) }),
  z.object({
    type: z.literal("crawl_board"),
    payload: z.object({
      boardId: id,
      query: boardQuerySchema,
      profileId: id.optional(),
      resumeScoring: z.boolean().optional(),
    }),
  }),
  z.object({
    type: z.literal("score_board"),
    payload: z.object({ boardId: id, profileId: id, resumeScoring: z.boolean().optional() }),
  }),
  z.object({ type: z.literal("crawl_interview"), payload: z.object({ digestId: id }) }),
]) satisfies z.ZodType<WorkInput>;
