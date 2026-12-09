import { beforeEach, describe, expect, it, vi } from "vitest";
import { matchKeywords, verbatimJobKeywords } from "./ats-keywords";
import type { ChatMessage } from "./llm";
import type { LlmRuntime } from "./llm-types";
import { emptyResume } from "./resume-factory";
import { craftResume } from "./workflow";

const { chat } = vi.hoisted(() => ({ chat: vi.fn() }));
vi.mock("./llm", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./llm")>()),
  chat,
}));

describe("verbatimJobKeywords", () => {
  it("uses the JD spelling, dedupes, and drops terms the JD does not contain", () => {
    expect(
      verbatimJobKeywords(
        ["postgresql", "PostgreSQL", "K8s", "distributed systems", "go"],
        "Google needs PostgreSQL, Kubernetes and distributed\nsystems.",
      ),
    ).toEqual(["PostgreSQL", "distributed systems"]);
  });
});

describe("Unicode hyphens", () => {
  it("keeps a JD keyword written with a non-breaking hyphen", () => {
    expect(verbatimJobKeywords(["on-call"], "Join the on\u2011call rotation")).toEqual(["on-call"]);
  });
});

describe("matchKeywords", () => {
  it("does not match inside longer terms or accept variants", () => {
    expect(matchKeywords("JavaScript, C++, Postgres, REST APIs", ["Java", "C", "C++", "PostgreSQL", "REST API"])).toEqual({
      hit: ["C++"],
      missed: ["Java", "C", "PostgreSQL", "REST API"],
    });
  });

  it("does not mistake everyday words or compound terms for short keywords", () => {
    expect(
      matchKeywords("Helped R&D go live and did the rest in Next.js", ["Go", "REST", "R", "JS"]).hit,
    ).toEqual([]);
    expect(matchKeywords("Go, R and REST with ASP.NET", ["Go", "R", "REST", ".NET"]).missed).toEqual([]);
  });

  it("matches next to Chinese text and punctuation", () => {
    expect(matchKeywords("使用Kafka做灰度发布，CI/CD。", ["Kafka", "灰度", "CI/CD"]).missed).toEqual([]);
  });

  it("ignores link targets but reads link labels", () => {
    expect(matchKeywords("[Portfolio](https://x.dev/rust) [GitHub](https://g.co)", ["Rust", "GitHub"])).toEqual({
      hit: ["GitHub"],
      missed: ["Rust"],
    });
  });
});

describe("craftResume keywords", () => {
  beforeEach(() => chat.mockReset());

  it("asks the next round for missed exact keywords and reports the verified result", async () => {
    const resume = (skill: string) =>
      JSON.stringify({ identity: { name: "A" }, skills: [{ category: "Data", items: [skill] }] });
    const judgment = (score: number) =>
      JSON.stringify({
        scores: { keywordHit: score, quantifiedImpact: score, experienceMatch: score, signalToNoise: score },
        overall: score,
        verdict: "rewrite",
        rank: "B",
        deductions: [],
        rewriteInstructions: [],
        atsKeywords: { hit: ["made up"], missed: [] },
        summary: "",
      });
    chat
      .mockResolvedValueOnce(resume("Postgres"))
      .mockResolvedValueOnce(judgment(70))
      .mockResolvedValueOnce(resume("PostgreSQL on\u2011call"))
      .mockResolvedValueOnce(judgment(95));

    const runtime = { kind: "mock" } as LlmRuntime;
    const result = await craftResume({
      // Crafted skills must be backed by the Master Resume, or they are dropped.
      masterResume: { ...emptyResume(), experiences: [], skills: [{ category: "Data", items: ["PostgreSQL", "on-call"] }] },
      jobDescription: "We use PostgreSQL.",
      jobKeywords: ["postgresql"],
      generator: runtime,
      judge: runtime,
    });

    const prompt = (call: number) =>
      (chat.mock.calls[call][0].messages as ChatMessage[]).at(-1)?.content ?? "";
    expect(prompt(0)).toContain("- PostgreSQL");
    expect(prompt(1)).toContain("Not found: PostgreSQL");
    expect(prompt(2)).toContain('do not appear verbatim in the resume: "PostgreSQL"');
    expect(result.rounds[0].judgment.atsKeywords).toEqual({ hit: [], missed: ["PostgreSQL"] });
    expect(result.resumeMarkdown).toContain("on-call");
    expect(result.judgment.atsKeywords).toEqual({ hit: ["PostgreSQL"], missed: [] });
  });
});
