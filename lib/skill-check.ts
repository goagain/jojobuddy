import type { CraftedResumeDoc } from "./crafted-schema";
import type { MasterResume } from "./schema";

/**
 * Judge models miss skills the generator adds to fit a JD (a test planted "C++" and only the
 * strongest judges caught it, and only when the JD asked for it). A skill is a plain claim we
 * can check in code: every item on the Skills line must be backed by the Master Resume.
 */

const SKIP_KEYS = new Set(["id", "url", "email", "phone", "userId"]);

/** Short forms a JD and a resume use for the same thing. Keys and values are lowercase. */
const ALIASES: Record<string, string[]> = {
  gcp: ["google cloud"],
  k8s: ["kubernetes"],
  postgres: ["postgresql"],
  golang: ["go"],
  js: ["javascript"],
  ts: ["typescript"],
  rails: ["ruby on rails"],
  ror: ["ruby on rails"],
  node: ["node.js"],
  nodejs: ["node.js"],
  sql: ["postgresql", "kql"],
  // Business terms: a named product backs its category, never the other way round.
  crm: ["salesforce", "hubspot", "zoho crm", "dynamics 365"],
  erp: ["sap", "netsuite", "oracle erp"],
  hris: ["workday", "bamboohr"],
  ms: ["microsoft"],
  seo: ["search engine optimization"],
  sem: ["search engine marketing"],
  gaap: ["generally accepted accounting principles"],
  kpi: ["key performance indicator", "key performance indicators"],
  kpis: ["key performance indicator", "key performance indicators"],
  "p&l": ["profit and loss", "profit & loss"],
  "m&a": ["mergers and acquisitions", "mergers & acquisitions"],
  "fp&a": ["financial planning and analysis", "financial planning & analysis"],
};

/** Folds plurals and verb forms so "LLMs" matches "LLM" and "alerting" matches "alert". */
function stem(word: string) {
  const stripped = word.replace(/(ing|ed|es|s)$/, "");
  return stripped.length >= 3 ? stripped : word;
}

function hasStem(index: MasterSkillText, word: string) {
  return index.stems.has(stem(word));
}

const STOPWORDS = new Set(["and", "or", "of", "the", "for", "with", "in", "on", "to", "a", "an", "&"]);

function collectStrings(value: unknown, out: string[]) {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, out);
  else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) if (!SKIP_KEYS.has(key)) collectStrings(item, out);
  }
}

function normalize(text: string) {
  return ` ${text.toLowerCase().replace(/[‐-―-]/g, " ").replace(/\s+/g, " ")} `;
}

/** Lowercased Master Resume text with hyphens folded to spaces, padded so word checks work at the edges. */
/**
 * Master Resume text: lowercased with hyphens folded to spaces (padded so word checks work at the
 * edges), plus the original casing for acronym checks, so "as" in prose never backs "Apache Spark".
 */
export type MasterSkillText = { lower: string; raw: string; stems: Set<string> };

export function masterSkillText(master: MasterResume): MasterSkillText {
  const strings: string[] = [];
  collectStrings(master, strings);
  const raw = strings.join(" \n ");
  const lower = normalize(raw);
  return { lower, raw, stems: new Set(words(lower).map(stem)) };
}

function escape(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Whole-word match that treats + # . as part of a word, so "C" does not match "C++" or "C#". */
function hasWord(text: string, word: string) {
  return new RegExp(`(?<![a-z0-9+#.])${escape(word)}(?![a-z0-9+#])`).test(text);
}

function words(phrase: string) {
  return phrase
    .split(/[\s/,]+/)
    .map((word) => word.replace(/^[^a-z0-9.#+]+|[^a-z0-9#+]+$/g, ""))
    .filter((word) => word && !STOPWORDS.has(word));
}

function supportedPart(part: string, index: MasterSkillText): boolean {
  const master = index.lower;
  const phrase = normalize(part).trim();
  if (!phrase) return true;
  if (master.includes(` ${phrase} `) || hasWord(master, phrase)) return true;
  if (ALIASES[phrase]?.some((alias) => hasWord(master, alias))) return true;

  const parts = words(phrase);
  if (parts.length === 0) return true;
  const backed = (word: string) =>
    hasWord(master, word) || hasStem(index, word) || Boolean(ALIASES[word]?.some((alias) => hasWord(master, alias)));
  // One word: a tool name ("Helm", "C++") must be backed; a lowercase concept ("security") is the judge's call.
  if (parts.length === 1) return backed(parts[0]) || !(isToolLike(part) || /^\s*[A-Z]/.test(part));

  // "large language models" ↔ "LLM", "retrieval augmented generation" ↔ "RAG".
  const acronym = escape(parts.map((word) => word[0]).join("").toUpperCase());
  if (new RegExp(`(?<![A-Za-z0-9])${acronym}s?(?![A-Za-z0-9])`).test(index.raw)) return true;
  // Concept phrases ("cost efficiency", "incident response") are the judge's call. Code only rejects
  // one that names a tool the Master Resume lacks ("GraphQL", "NoSQL", "IaC").
  return part
    .split(/[\s/,&‐-―-]+/)
    .filter(isToolLike)
    .flatMap((token) => words(normalize(token).trim()))
    .every(backed);
}

/** Tokens shaped like product or tech names: digits or + # . inside, mixed case (gRPC, NoSQL), or acronyms (AWS, SLOs). */
function isToolLike(token: string) {
  const word = token.replace(/^[^A-Za-z0-9.#+]+|[^A-Za-z0-9#+]+$/g, "");
  if (!word) return false;
  return /[0-9+#]|\w\.\w/.test(word) || /^[A-Za-z][a-z]*[A-Z]/.test(word) || /^[A-Z]{2,}s?$/.test(word);
}

/**
 * True when the Master Resume backs this Skills item. "Ruby/Rails" needs both halves. A trailing
 * parenthetical only rescues a one-word item it spells out ("RAG (retrieval-augmented generation)");
 * it cannot rescue a phrase ("Relational & NoSQL (operational experience)").
 */
export function isSupportedSkill(item: string, master: MasterSkillText): boolean {
  const paren = item.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
  if (paren) {
    if (isSupportedSkill(paren[1], master)) return true;
    return !/\s/.test(paren[1].trim()) && isSupportedSkill(paren[2], master);
  }
  const slashParts = item.split("/").map((part) => part.trim()).filter(Boolean);
  if (slashParts.length < 2) return supportedPart(item, master);
  // "CI/CD" appears as written; otherwise every half must stand on its own.
  if (hasWord(master.lower, normalize(item).trim())) return true;
  return slashParts.every((part) => supportedPart(part, master));
}

/** Remove Skills items the Master Resume does not back, and any group left empty. */
export function dropUnsupportedSkills(
  crafted: CraftedResumeDoc,
  master: MasterResume,
): { crafted: CraftedResumeDoc; dropped: string[] } {
  const text = masterSkillText(master);
  const dropped: string[] = [];
  const skills = crafted.skills
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (isSupportedSkill(item, text)) return true;
        dropped.push(item);
        return false;
      }),
    }))
    .filter((group) => group.items.length > 0);
  return dropped.length ? { crafted: { ...crafted, skills }, dropped } : { crafted, dropped };
}
