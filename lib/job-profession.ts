const TECH_TITLE =
  /\b(engineers?|engineering|developers?|programmers?|software|sre|devops|sdet|qa|full[- ]?stack|front[- ]?end|back[- ]?end|architects?|technical|technology|data|machine learning|ml|ai|cloud|cyber ?security|security|infrastructure|platform|scientists?)\b/i;
const TECH_TITLE_ZH = /工程师|程序员|算法|架构师|研发|前端|后端|全栈|软件|运维|数据|技术|(?<!商务|业务|客户|市场)开发/;

/**
 * True only when the title is known and has no technical word. Unknown or mixed titles count as
 * technical, so they keep the prompts the app was tuned with.
 */
export function isNonTechnicalTitle(title: string | undefined): boolean {
  const text = (title ?? "").trim();
  if (!text) return false;
  return !TECH_TITLE.test(text) && !/\bIT\b/.test(text) && !TECH_TITLE_ZH.test(text);
}
