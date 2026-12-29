import type { LlmScope } from "./llm-types";

export type ModelVersion = { family: string; major: number; minor: number; preview: boolean };

// Trailing parts that name a snapshot or alias, not a different model.
const SNAPSHOT =
  /(?:[-@]\d{4}-\d{2}-\d{2}|-\d{2}-\d{4}|[-@]\d{8}|-\d{6}|-\d{4}|-\d{3}|[-:]latest|-v\d+:\d+)$/;
const PREVIEW = /-(?:preview|experimental|exp|beta)(?:-\d{2}-\d{2})?$/;
// "5", "5.6" or "5-6". Not a size or count: 70b, 8x7b, 32k, 1m.
const VERSION = /(?<![\d.])(\d{1,2})(?:[.-](\d{1,2})(?![\da-z.]))?(?![\d.]|[bkmx](?![a-z]))|(?<![\d.])(\d{1,2})\.(\d{1,2})(?=[a-z])(?![bkmx](?![a-z]))/;

/**
 * Splits a model id into its family (the id without version and snapshot) and version.
 * Null when there is no readable version, so callers leave the model alone.
 */
export function parseModelVersion(modelId: string): ModelVersion | null {
  const id = modelId.trim().toLowerCase();
  // Fine-tunes are the user's own work, not a vendor release.
  if (id.startsWith("ft:")) return null;
  const slash = id.lastIndexOf("/") + 1;
  let name = id.slice(slash);
  let preview = false;
  for (;;) {
    const next = name.replace(SNAPSHOT, "");
    if (next !== name) {
      name = next;
    } else if (PREVIEW.test(name)) {
      name = name.replace(PREVIEW, "");
      preview = true;
    } else {
      break;
    }
  }
  // OpenAI's main line went gpt-4, gpt-4-turbo, gpt-4o, gpt-4.1, gpt-5.
  name = name.replace(/^gpt-4o/, "gpt-4").replace(/^(gpt-[\d.]+)-turbo$/, "$1");

  const match = name.match(VERSION);
  if (!match || match.index === undefined) return null;
  const rest = `${name.slice(0, match.index)}-${name.slice(match.index + match[0].length)}`;
  const family = rest.split(/[-:_.]+/).filter(Boolean).join("-");
  if (!family) return null;
  return {
    family: id.slice(0, slash) + family,
    major: Number(match[1] ?? match[3]),
    minor: Number(match[2] ?? match[4] ?? 0),
    preview,
  };
}

/**
 * Models with a newer version of the same family under the same provider.
 * A personal model never outdates a shared one (other users cannot see the replacement),
 * and a preview never outdates a stable release.
 */
export function findLegacyModels<T extends { providerId: string; modelId: string; scope?: LlmScope }>(
  models: T[],
): T[] {
  const parsed = models.flatMap((model) => {
    const version = parseModelVersion(model.modelId);
    return version ? [{ model, version }] : [];
  });
  return parsed
    .filter(({ model, version }) =>
      parsed.some(
        (other) =>
          other.model.providerId === model.providerId &&
          other.version.family === version.family &&
          (other.model.scope === "global" || model.scope !== "global") &&
          (!other.version.preview || version.preview) &&
          (other.version.major > version.major ||
            (other.version.major === version.major && other.version.minor > version.minor)),
      ),
    )
    .map(({ model }) => model);
}
