import { describe, expect, it } from "vitest";
import { isNonTechnicalTitle } from "./job-profession";

describe("isNonTechnicalTitle", () => {
  it("keeps technical, mixed, and unknown titles on the technical prompts", () => {
    for (const title of [
      "Senior Software Engineer, Backend", "Engineering Manager", "Full-Stack Developer", "Data Scientist",
      "Technical Program Manager", "Solutions Architect", "IT Manager", "高级全栈工程师（平台方向）", "算法研究员", "后端开发", "", undefined,
    ]) expect(isNonTechnicalTitle(title), title).toBe(false);
  });

  it("recognizes non-technical titles", () => {
    for (const title of ["Account Executive", "Marketing Manager", "Senior Accountant", "HR Business Partner", "Registered Nurse", "市场经理", "商务开发经理"])
      expect(isNonTechnicalTitle(title), title).toBe(true);
  });
});
