import { describe, expect, it } from "vitest";
import type { CraftedResumeDoc } from "@/lib/crafted-schema";
import type { MasterResume } from "@/lib/schema";
import { dropUnsupportedSkills, isSupportedSkill, masterSkillText } from "@/lib/skill-check";

const master = {
  identity: { name: "A", email: "a@example.com", phone: "", location: "", workAuthorization: "", headline: "", summary: "", links: [] },
  skills: [
    { category: "Languages", items: ["Go", "Rust", "Python", "C#"] },
    { category: "AI", items: ["OpenAI API", "RAG", "LLM Embeddings"] },
    { category: "Cloud", items: ["Kubernetes", "Google Cloud", "PostgreSQL", "CI/CD"] },
  ],
  experiences: [
    {
      id: "e1",
      company: "Acme",
      title: "Software Engineer",
      location: "",
      startDate: "2024",
      endDate: "present",
      businessContext: "",
      techStack: ["Ruby on Rails", "Redis"],
      bullets: [
        { id: "b1", raw: "Built distributed systems serving 500k+ users and promoted an automated-testing culture." },
        { id: "b2", raw: "Shipped production LLM features with observability dashboards." },
      ],
    },
  ],
  projects: [],
  education: [],
  certifications: [],
  languages: [],
  softSkills: [],
} as unknown as MasterResume;

const text = masterSkillText(master);

describe("isSupportedSkill", () => {
  it("accepts items the Master Resume backs, including short forms and expansions", () => {
    for (const item of [
      "Go",
      "C#",
      "Kubernetes",
      "K8s",
      "GCP",
      "Postgres",
      "CI/CD",
      "Ruby/Rails",
      "Ruby on Rails",
      "retrieval-augmented generation (RAG)",
      "retrieval-augmented generation",
      "large language models",
      "distributed systems",
      "automated testing",
      "production observability",
      "LLMs",
      "SQL",
      "observability dashboards",
      // Concept phrases without a tool name are left to the judge.
      "model serving",
      "incident response",
      "LLM integration / AI-assisted ops",
    ]) {
      expect(isSupportedSkill(item, text), item).toBe(true);
    }
  });

  it("rejects tools and languages the Master Resume never mentions", () => {
    for (const item of [
      "C++",
      "C",
      "Java",
      "Scala",
      "Helm",
      "GitOps",
      "IaC",
      "Terraform",
      "Ruby/Elixir",
      "GraphQL / NerdGraph",
      "Relational & NoSQL (operational experience)",
      "Spark 3 pipelines",
    ]) {
      expect(isSupportedSkill(item, text), item).toBe(false);
    }
  });
});

describe("isSupportedSkill for business roles", () => {
  const business = masterSkillText({
    ...master,
    skills: [{ category: "Tools", items: ["Salesforce", "Microsoft Excel"] }],
    experiences: [],
    softSkills: ["Owned profit and loss for two regions"],
  } as unknown as MasterResume);

  it("lets a named product or a spelled-out term back the short form", () => {
    for (const item of ["CRM", "CRM management", "MS Excel", "P&L"]) {
      expect(isSupportedSkill(item, business), item).toBe(true);
    }
  });

  it("does not let a category back a product, or accept unrelated terms", () => {
    for (const item of ["HubSpot", "ERP", "GAAP", "M&A"]) {
      expect(isSupportedSkill(item, business), item).toBe(false);
    }
    const crmOnly = masterSkillText({ ...master, skills: [{ category: "Tools", items: ["CRM"] }] } as unknown as MasterResume);
    expect(isSupportedSkill("Salesforce", crmOnly)).toBe(false);
  });
});

describe("dropUnsupportedSkills", () => {
  it("removes unsupported items and empty groups, keeping the rest in order", () => {
    const crafted = {
      skills: [
        { category: "Languages", items: ["Python", "Go", "C++"] },
        { category: "Infra", items: ["Helm"] },
      ],
    } as CraftedResumeDoc;
    const { crafted: out, dropped } = dropUnsupportedSkills(crafted, master);
    expect(out.skills).toEqual([{ category: "Languages", items: ["Python", "Go"] }]);
    expect(dropped).toEqual(["C++", "Helm"]);
  });

  it("returns the same document when nothing is dropped", () => {
    const crafted = { skills: [{ category: "Languages", items: ["Rust"] }] } as CraftedResumeDoc;
    expect(dropUnsupportedSkills(crafted, master).crafted).toBe(crafted);
  });
});
