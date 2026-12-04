export type KeywordMatch = { hit: string[]; missed: string[] };

/** Literal, case-insensitive match that does not fire inside a longer term (Java / JavaScript, C / C++). */
function findVerbatim(text: string, keyword: string): string | null {
  const escaped = keyword
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\s+/g, "\\s+");
  if (!escaped) return null;
  const start = /^[a-z0-9]/i.test(keyword.trim()) ? "(?<![A-Za-z0-9])" : "";
  const end = /[a-z0-9]$/i.test(keyword.trim()) ? "(?![A-Za-z0-9+#])" : "";
  const pattern = `${start}${escaped}${end}`;
  const match = text.match(new RegExp(pattern)) ?? text.match(new RegExp(pattern, "i"));
  return match ? match[0].replace(/\s+/g, " ") : null;
}

/** Keep only keywords the JD really contains, spelled the way the JD spells them. */
export function verbatimJobKeywords(keywords: string[], jobDescription: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const keyword of keywords) {
    const found = findVerbatim(jobDescription, keyword);
    if (!found || seen.has(found.toLowerCase())) continue;
    seen.add(found.toLowerCase());
    result.push(found);
  }
  return result;
}

/** Check which keywords a reader sees in the resume. Link targets do not count. */
export function matchKeywords(resumeMarkdown: string, keywords: string[]): KeywordMatch {
  const visible = resumeMarkdown.replace(/\]\([^)]*\)/g, "]");
  const hit: string[] = [];
  const missed: string[] = [];
  for (const keyword of keywords) {
    (findVerbatim(visible, keyword) ? hit : missed).push(keyword);
  }
  return { hit, missed };
}

export function missedKeywordInstruction(missed: string[]): string {
  return `These JD keywords do not appear verbatim in the resume: ${missed.map((word) => JSON.stringify(word)).join(", ")}. For each one the Master Resume supports, replace the synonym, abbreviation, or paraphrase with the exact JD spelling. Skip any the Master Resume does not support.`;
}
