import type { LlmScope } from "./llm-types";

type ClaudeVersion = { family: string; major: number; minor: number };

const FAMILY = "opus|sonnet|haiku|fable|mythos";
// Versions are 1-2 digits; an 8-digit date is a snapshot suffix.
const SUFFIX = "(?:[-@]\\d{8}|-latest)?$";
const FAMILY_FIRST = new RegExp(`^claude-(${FAMILY})-(\\d{1,2})(?:[-.](\\d{1,2}))?${SUFFIX}`);
const VERSION_FIRST = new RegExp(`^claude-(\\d{1,2})(?:[-.](\\d{1,2}))?-(${FAMILY})${SUFFIX}`);

/** Null for anything that is not plainly "Claude <family> <version>", so callers leave it alone. */
export function parseClaudeVersion(modelId: string): ClaudeVersion | null {
  const id = modelId.trim().toLowerCase().replace(/^anthropic\//, "");
  const current = id.match(FAMILY_FIRST);
  if (current) {
    return { family: current[1], major: Number(current[2]), minor: Number(current[3] ?? 0) };
  }
  // claude-3-7-sonnet-20250219
  const old = id.match(VERSION_FIRST);
  if (old) return { family: old[3], major: Number(old[1]), minor: Number(old[2] ?? 0) };
  return null;
}

/**
 * Models with a newer version of the same family under the same provider.
 * A personal model never outdates a shared one: other users cannot see the replacement.
 */
export function findLegacyModels<T extends { providerId: string; modelId: string; scope?: LlmScope }>(
  models: T[],
): T[] {
  const parsed = models.flatMap((model) => {
    const version = parseClaudeVersion(model.modelId);
    return version ? [{ model, version }] : [];
  });
  return parsed
    .filter(({ model, version }) =>
      parsed.some(
        (other) =>
          other.model.providerId === model.providerId &&
          other.version.family === version.family &&
          (other.model.scope === "global" || model.scope !== "global") &&
          (other.version.major > version.major ||
            (other.version.major === version.major && other.version.minor > version.minor)),
      ),
    )
    .map(({ model }) => model);
}
