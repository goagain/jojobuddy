import {
  buildHeavensDoorMessages,
  buildStarPlatinumMessages,
} from "./prompts";
import { type KeywordMatch, asciiHyphens, matchKeywords, missedKeywordInstruction, verbatimJobKeywords } from "./ats-keywords";
import { chat, extractJsonObject, type ReasoningEffort } from "./llm";
import { isNonTechnicalTitle } from "./job-profession";
import type { LlmRuntime, UsedModel } from "./llm-types";
import {
  type Judgment,
  type MasterResume,
  judgmentSchema,
  rankFromScore,
  weightedOverall,
} from "./schema";
import type { CraftedResumeDoc } from "./crafted-schema";
import { parseAndNormalizeCrafted, renderCraftedResumeMarkdown } from "./render-crafted-resume";
import { sortResumeByTime } from "./resume-factory";
import type { CraftOptions, CraftPartial, CraftResult, CraftRound } from "./types";

export type { CraftOptions, CraftResult, CraftRound };

/**
 * Medium spends most of each call on hidden reasoning. For the judge it caught no more
 * planted false claims than low; a stronger judge model did.
 */
const CRAFT_EFFORT: ReasoningEffort = "low";
/** Third rounds rarely raised the score but added about two minutes. */
const DEFAULT_MAX_ROUNDS = 2;

function toUsed(runtime: LlmRuntime): UsedModel {
  return {
    providerName: runtime.providerName,
    kind: runtime.kind,
    label: runtime.modelLabel,
    modelId: runtime.modelId,
  };
}

function normalizeJudgment(raw: unknown): Judgment {
  const parsed = judgmentSchema.parse(raw);
  const overall = weightedOverall(parsed.scores);
  const verdict = rankFromScore(overall);
  const rankMap = {
    s_rank: "S",
    pass: "A",
    rewrite: overall >= 70 ? "B" : "C",
    reject: "D",
  } as const;
  return {
    ...parsed,
    overall,
    verdict,
    rank: rankMap[verdict],
  };
}

export async function generateResume(input: {
  masterResume: MasterResume;
  jobDescription: string;
  jobLocation?: string;
  jobKeywords?: string[];
  runtime: LlmRuntime;
  rewriteInstructions?: string[];
  previousCrafted?: CraftedResumeDoc;
  nonTechnical?: boolean;
}): Promise<{ crafted: CraftedResumeDoc; resumeMarkdown: string }> {
  const content = await chat({
    runtime: input.runtime,
    json: true,
    reasoningEffort: CRAFT_EFFORT,
    messages: buildStarPlatinumMessages({
      masterResumeJson: JSON.stringify(sortResumeByTime(input.masterResume), null, 2),
      jobDescription: input.jobDescription,
      jobKeywords: input.jobKeywords,
      rewriteInstructions: input.rewriteInstructions,
      previousCraftedJson: input.previousCrafted
        ? JSON.stringify(input.previousCrafted, null, 2)
        : undefined,
      nonTechnical: input.nonTechnical,
    }),
  });

  const crafted = parseAndNormalizeCrafted(
    extractJsonObject(asciiHyphens(content)),
    input.masterResume,
    input.jobLocation,
  );
  return {
    crafted,
    resumeMarkdown: renderCraftedResumeMarkdown(crafted),
  };
}

export async function judgeResume(input: {
  jobDescription: string;
  resumeMarkdown: string;
  keywordMatch?: KeywordMatch;
  masterResumeJson?: string;
  nonTechnical?: boolean;
  runtime: LlmRuntime;
}): Promise<Judgment> {
  const content = await chat({
    runtime: input.runtime,
    json: true,
    reasoningEffort: CRAFT_EFFORT,
    messages: buildHeavensDoorMessages(input),
  });

  const judgment = normalizeJudgment(extractJsonObject(content));
  return input.keywordMatch ? { ...judgment, atsKeywords: input.keywordMatch } : judgment;
}

export async function craftResume(input: {
  masterResume: MasterResume;
  jobTitle?: string;
  jobDescription: string;
  jobLocation?: string;
  jobKeywords?: string[];
  generator: LlmRuntime;
  judge: LlmRuntime;
  options?: CraftOptions;
  onProgress?: (progress: { step: string; percent?: number }) => Promise<void> | void;
  /** Called when a draft is written, and again once it is scored if another round follows. */
  onPartial?: (partial: CraftPartial) => Promise<void> | void;
}): Promise<CraftResult> {
  const autoRefine = input.options?.autoRefine ?? true;
  const threshold = input.options?.threshold ?? 85;
  const maxRounds = input.options?.maxRounds ?? DEFAULT_MAX_ROUNDS;
  const usedModels = {
    generator: toUsed(input.generator),
    judge: toUsed(input.judge),
  };

  const nonTechnical = isNonTechnicalTitle(input.jobTitle);
  const jobKeywords = verbatimJobKeywords(input.jobKeywords ?? [], input.jobDescription);
  const masterResumeJson = JSON.stringify(sortResumeByTime(input.masterResume), null, 2);
  const rounds: CraftRound[] = [];
  let previousCrafted: CraftedResumeDoc | undefined;
  let rewriteInstructions: string[] | undefined;

  const finish = (stoppedReason: CraftResult["stoppedReason"]): CraftResult => {
    // A rewrite can score lower than the round before it. On a tie, keep the later one.
    const best = rounds.reduce((top, item) => (item.judgment.overall >= top.judgment.overall ? item : top));
    return {
      resumeMarkdown: best.resumeMarkdown,
      crafted: best.crafted,
      judgment: best.judgment,
      rounds,
      finalRound: best.round,
      stoppedReason,
      usedModels,
    };
  };

  for (let round = 1; round <= maxRounds; round += 1) {
    const base = Math.round(((round - 1) / maxRounds) * 100);
    await input.onProgress?.({
      step: `Star Platinum · round ${round}/${maxRounds}`,
      percent: Math.min(90, base + 10),
    });
    const { crafted, resumeMarkdown } = await generateResume({
      masterResume: input.masterResume,
      jobDescription: input.jobDescription,
      jobLocation: input.jobLocation,
      jobKeywords,
      runtime: input.generator,
      previousCrafted,
      rewriteInstructions,
      nonTechnical,
    });
    await input.onPartial?.({ rounds: [...rounds, { round, resumeMarkdown, crafted }], usedModels });
    await input.onProgress?.({
      step: `Heaven's Door · round ${round}/${maxRounds}`,
      percent: Math.min(95, base + 25),
    });
    const keywordMatch = jobKeywords.length ? matchKeywords(resumeMarkdown, jobKeywords) : undefined;
    const judgment = await judgeResume({
      jobDescription: input.jobDescription,
      resumeMarkdown,
      keywordMatch,
      masterResumeJson,
      nonTechnical,
      runtime: input.judge,
    });

    const previousOverall = rounds.at(-1)?.judgment.overall;
    rounds.push({ round, resumeMarkdown, crafted, judgment });

    if (judgment.overall >= 90) return finish("s_rank");
    if (!autoRefine || judgment.overall >= threshold) return finish("threshold");
    if (round < maxRounds && previousOverall !== undefined && judgment.overall <= previousOverall) {
      return finish("no_gain");
    }
    if (round < maxRounds) await input.onPartial?.({ rounds: [...rounds], usedModels });

    previousCrafted = crafted;
    rewriteInstructions = keywordMatch?.missed.length
      ? [...judgment.rewriteInstructions, missedKeywordInstruction(keywordMatch.missed)]
      : judgment.rewriteInstructions;
  }

  return finish("max_rounds");
}
