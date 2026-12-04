import { describe, expect, it } from "vitest";
import { buildHeavensDoorMessages } from "./prompts";

const base = { jobDescription: "Build AI agents.", resumeMarkdown: "# Tailored" };

describe("buildHeavensDoorMessages", () => {
  it("gives the judge the master resume so it can check facts", () => {
    const last = buildHeavensDoorMessages({ ...base, masterResumeJson: '{"fact":"one agent"}' }).at(-1);
    expect(last?.content).toContain("Master Resume (ground truth");
    expect(last?.content).toContain('{"fact":"one agent"}');
  });

  it("leaves the section out when no master resume is given", () => {
    expect(buildHeavensDoorMessages(base).at(-1)?.content).not.toContain("Master Resume (ground truth");
  });
});
