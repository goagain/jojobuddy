import { describe, expect, it } from "vitest";
import { findLegacyModels, parseClaudeVersion } from "./legacy-models";

const model = (modelId: string, scope: "global" | "personal" = "global", providerId = "p1") => ({
  modelId,
  scope,
  providerId,
});
const legacyIds = (models: ReturnType<typeof model>[]) => findLegacyModels(models).map((item) => item.modelId);

describe("parseClaudeVersion", () => {
  it.each([
    ["claude-opus-5-6", "opus", 5, 6],
    ["claude-sonnet-5", "sonnet", 5, 0],
    ["claude-opus-4-20250514", "opus", 4, 0],
    ["claude-opus-4-5-20251101", "opus", 4, 5],
    ["claude-3-7-sonnet-20250219", "sonnet", 3, 7],
    ["claude-3-opus-latest", "opus", 3, 0],
    ["anthropic/claude-opus-4.5", "opus", 4, 5],
  ])("reads %s", (id, family, major, minor) => {
    expect(parseClaudeVersion(id)).toEqual({ family, major, minor });
  });

  it.each(["star-platinum-mock", "gpt-5.4-mini", "qwen3:8b", "claude-opus-5-6-fast", "my-claude-opus-4"])(
    "does not recognise %s",
    (id) => expect(parseClaudeVersion(id)).toBeNull(),
  );
});

describe("findLegacyModels", () => {
  it("keeps the newest of each family", () => {
    const keep = ["claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-6", "claude-fable-5-2"];
    const drop = [
      "claude-sonnet-5-5",
      "claude-opus-5-5",
      "claude-opus-5",
      "claude-sonnet-5",
      "claude-opus-4-8",
      "claude-sonnet-4-6",
      "claude-opus-4-5-20251101",
    ];
    expect(legacyIds([...drop, ...keep, "gpt-4o"].map((id) => model(id)))).toEqual(drop);
  });

  it("compares numerically, and keeps two ids of the same version", () => {
    expect(legacyIds([model("claude-opus-5-9"), model("claude-opus-5-10")])).toEqual(["claude-opus-5-9"]);
    expect(legacyIds([model("claude-opus-4-5"), model("claude-opus-4-5-20251101")])).toEqual([]);
  });

  it("does not compare across providers", () => {
    expect(legacyIds([model("claude-opus-5"), model("claude-opus-5-6", "global", "p2")])).toEqual([]);
  });

  it("never drops a shared model for a newer personal one", () => {
    expect(legacyIds([model("claude-opus-5"), model("claude-opus-5-6", "personal")])).toEqual([]);
    expect(legacyIds([model("claude-opus-5", "personal"), model("claude-opus-5-6")])).toEqual(["claude-opus-5"]);
  });
});
