import { describe, expect, it } from "vitest";
import { findLegacyModels, parseModelVersion } from "./legacy-models";

const model = (modelId: string, scope: "global" | "personal" = "global", providerId = "p1") => ({
  modelId,
  scope,
  providerId,
});
const legacyIds = (ids: string[]) => findLegacyModels(ids.map((id) => model(id))).map((item) => item.modelId);

describe("parseModelVersion", () => {
  it.each([
    ["claude-opus-5-6", "claude-opus", 5, 6],
    ["claude-sonnet-5", "claude-sonnet", 5, 0],
    ["claude-opus-4-20250514", "claude-opus", 4, 0],
    ["claude-opus-4-5-20251101", "claude-opus", 4, 5],
    ["claude-3-7-sonnet-20250219", "claude-sonnet", 3, 7],
    ["claude-3-opus-latest", "claude-opus", 3, 0],
    ["anthropic/claude-opus-4.5", "anthropic/claude-opus", 4, 5],
    ["gpt-5.4-mini", "gpt-mini", 5, 4],
    ["gpt-4o-mini-2024-07-18", "gpt-mini", 4, 0],
    ["gpt-4-turbo-2024-04-09", "gpt", 4, 0],
    ["gpt-4-0613", "gpt", 4, 0],
    ["gpt-4-32k", "gpt-32k", 4, 0],
    ["o4-mini", "o-mini", 4, 0],
    ["gemini-2.0-flash-001", "gemini-flash", 2, 0],
    ["gemini-2.5-flash-lite", "gemini-flash-lite", 2, 5],
    ["grok-4-1-fast", "grok-fast", 4, 1],
    ["deepseek-v3.2", "deepseek-v", 3, 2],
    ["glm-4.5v", "glm-v", 4, 5],
    ["qwen3:8b", "qwen-8b", 3, 0],
    ["qwen2.5:latest", "qwen", 2, 5],
    ["llama-3.3-70b-versatile", "llama-70b-versatile", 3, 3],
    ["gemma-3-27b-it", "gemma-27b-it", 3, 0],
    ["mistral:7b-instruct-v0.2", "mistral-7b-instruct-v", 0, 2],
  ])("reads %s", (id, family, major, minor) => {
    expect(parseModelVersion(id)).toMatchObject({ family, major, minor });
  });

  it.each([
    "star-platinum-mock",
    "deepseek-chat",
    "mistral-large-2411",
    "text-embedding-ada-002",
    "gpt-oss-20b",
    "gpt-oss:120b",
    "mixtral-8x7b",
    "ft:gpt-4o-mini:org::abc1",
  ])("finds no version in %s", (id) => expect(parseModelVersion(id)).toBeNull());
});

describe("findLegacyModels", () => {
  it.each([
    [
      "Claude",
      ["claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-6", "claude-fable-5-2"],
      ["claude-sonnet-5-5", "claude-opus-5", "claude-opus-4-5-20251101", "claude-3-7-sonnet-20250219"],
    ],
    [
      "OpenAI",
      ["gpt-5.4", "gpt-5.4-mini", "gpt-5-nano", "o4-mini", "o3", "gpt-oss-20b", "text-embedding-3-small"],
      ["gpt-3.5-turbo", "gpt-4", "gpt-4o", "gpt-4.1", "gpt-5", "gpt-4o-mini", "o3-mini", "o1"],
    ],
    [
      "compatible APIs",
      ["deepseek-v3.2", "deepseek-chat", "grok-4", "grok-4-1-fast", "gemini-2.5-pro", "gemini-2.5-flash-lite"],
      ["deepseek-v3", "grok-3", "grok-4-fast", "gemini-1.5-pro", "gemini-2.0-flash-lite-001"],
    ],
    ["Ollama", ["qwen3:8b", "qwen3:32b", "llama3.1:70b", "llama3.2:3b"], ["qwen2.5:32b"]],
  ])("keeps the newest of each %s family", (_name, keep, drop) => {
    expect(legacyIds([...drop, ...keep])).toEqual(drop);
  });

  it("compares numerically, and keeps two ids of the same version", () => {
    expect(legacyIds(["claude-opus-5-9", "claude-opus-5-10"])).toEqual(["claude-opus-5-9"]);
    expect(legacyIds(["claude-opus-4-5", "claude-opus-4-5-20251101"])).toEqual([]);
  });

  it("never drops a stable release for a preview", () => {
    expect(legacyIds(["gemini-2.5-pro", "gemini-3-pro-preview"])).toEqual([]);
    expect(legacyIds(["gemini-2.5-pro-preview-05-06", "gemini-3-pro-preview"])).toEqual([
      "gemini-2.5-pro-preview-05-06",
    ]);
  });

  it("does not compare across providers", () => {
    expect(findLegacyModels([model("gpt-5"), model("gpt-5.4", "global", "p2")])).toEqual([]);
  });

  it("never drops a shared model for a newer personal one", () => {
    expect(findLegacyModels([model("gpt-5"), model("gpt-5.4", "personal")])).toEqual([]);
    expect(findLegacyModels([model("gpt-5", "personal"), model("gpt-5.4")])).toHaveLength(1);
  });
});
