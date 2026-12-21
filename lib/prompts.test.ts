import { describe, expect, it } from "vitest";
import {
  buildHeavensDoorMessages,
  buildStarPlatinumMessages,
  HEAVENS_DOOR_SYSTEM,
  STAR_PLATINUM_SYSTEM,
} from "./prompts";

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

describe("non-technical rules", () => {
  const star = { masterResumeJson: "{}", jobDescription: "JD" };

  it("leaves the system prompts untouched for technical jobs", () => {
    expect(buildStarPlatinumMessages(star)[0].content).toBe(STAR_PLATINUM_SYSTEM);
    expect(buildHeavensDoorMessages(base)[0].content).toBe(HEAVENS_DOOR_SYSTEM);
  });

  it("only appends to them for non-technical jobs", () => {
    const generator = buildStarPlatinumMessages({ ...star, nonTechnical: true })[0].content;
    const judge = buildHeavensDoorMessages({ ...base, nonTechnical: true })[0].content;
    expect(generator.startsWith(STAR_PLATINUM_SYSTEM)).toBe(true);
    expect(generator).toContain("Certifications");
    expect(judge.startsWith(HEAVENS_DOOR_SYSTEM)).toBe(true);
    expect(judge).toContain("non-technical role");
  });
});
