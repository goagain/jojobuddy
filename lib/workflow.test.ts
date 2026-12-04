import { afterEach, describe, expect, it, vi } from "vitest";
import { chat } from "@/lib/llm";
import type { LlmRuntime } from "@/lib/llm-types";
import { SAMPLE_MASTER_RESUME } from "@/lib/sample-resume";
import { craftResume } from "@/lib/workflow";

vi.mock("@/lib/llm", async (original) => ({
  ...(await original<typeof import("@/lib/llm")>()),
  chat: vi.fn(),
}));

const runtime: LlmRuntime = {
  providerId: "p1",
  providerName: "Test",
  kind: "openai",
  modelId: "gpt-5-mini",
  modelLabel: "gpt-5-mini",
  baseUrl: "https://api.openai.com/v1",
  apiKey: "sk-test",
};

/** Each round returns a resume whose summary names the round, then the given score. */
function stubScores(scores: number[]) {
  let call = 0;
  vi.mocked(chat).mockImplementation(async () => {
    const round = Math.floor(call / 2);
    const judging = call % 2 === 1;
    call += 1;
    if (!judging) {
      return JSON.stringify({
        language: "en",
        identity: { name: "Test" },
        summary: `Draft ${round + 1}`,
        skills: [],
        experiences: [],
        projects: [],
        education: [],
        extras: [],
      });
    }
    const score = scores[round];
    return JSON.stringify({
      scores: { keywordHit: score, quantifiedImpact: score, experienceMatch: score, signalToNoise: score },
      overall: score,
      verdict: "rewrite",
      rank: "B",
      deductions: [],
      rewriteInstructions: ["Tighten"],
      atsKeywords: { hit: [], missed: [] },
      summary: "",
    });
  });
}

function craft(options?: { threshold?: number; maxRounds?: number; autoRefine?: boolean }) {
  return craftResume({
    masterResume: SAMPLE_MASTER_RESUME,
    jobDescription: "Engineer",
    generator: runtime,
    judge: runtime,
    options,
  });
}

describe("craftResume rounds", () => {
  afterEach(() => vi.mocked(chat).mockReset());

  it("stops after two rounds by default", async () => {
    stubScores([70, 75, 99]);
    const result = await craft();
    expect(result.rounds).toHaveLength(2);
    expect(result.stoppedReason).toBe("max_rounds");
    expect(result.finalRound).toBe(2);
  });

  it("returns the best round when a rewrite scores lower", async () => {
    stubScores([83, 78]);
    const result = await craft();
    expect(result.finalRound).toBe(1);
    expect(result.judgment.overall).toBe(83);
    expect(result.resumeMarkdown).toContain("Draft 1");
    expect(result.crafted?.summary).toBe("Draft 1");
  });

  it("stops early when a rewrite does not raise the score", async () => {
    stubScores([80, 80, 99]);
    const result = await craft({ maxRounds: 4 });
    expect(result.rounds).toHaveLength(2);
    expect(result.stoppedReason).toBe("no_gain");
    expect(result.finalRound).toBe(2);
  });

  it("stops at the threshold", async () => {
    stubScores([86]);
    const result = await craft();
    expect(result.rounds).toHaveLength(1);
    expect(result.stoppedReason).toBe("threshold");
  });

  it("reports each draft before it is scored, and its score before the next draft", async () => {
    stubScores([70, 75]);
    const seen: (number | null)[][] = [];
    await craftResume({
      masterResume: SAMPLE_MASTER_RESUME,
      jobDescription: "Engineer",
      generator: runtime,
      judge: runtime,
      onPartial: ({ rounds }) => {
        seen.push(rounds.map((item) => item.judgment?.overall ?? null));
      },
    });
    expect(seen).toEqual([[null], [70], [70, null]]);
  });

  it("writes and judges with low reasoning effort", async () => {
    stubScores([86]);
    await craft();
    expect(vi.mocked(chat).mock.calls.map(([request]) => request.reasoningEffort)).toEqual(["low", "low"]);
  });
});
