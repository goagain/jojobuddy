import { afterEach, describe, expect, it, vi } from "vitest";
import { anthropicMessagesUrl, anthropicModelsUrl, chat, extractJsonObject, normalizeOpenAiBase, supportsAnthropicEffort, supportsReasoningEffort, usesMaxCompletionTokens } from "@/lib/llm";
import type { LlmRuntime } from "@/lib/llm-types";

function runtime(partial: Partial<LlmRuntime> & Pick<LlmRuntime, "kind" | "modelId">): LlmRuntime {
  return {
    providerId: "p1",
    providerName: partial.providerName ?? "Test",
    kind: partial.kind,
    modelId: partial.modelId,
    modelLabel: partial.modelLabel ?? partial.modelId,
    baseUrl: partial.baseUrl ?? "https://api.openai.com/v1",
    apiKey: partial.apiKey ?? "sk-test",
  };
}

describe("usesMaxCompletionTokens", () => {
  it("always true for official openai kind", () => {
    expect(usesMaxCompletionTokens("openai", "gpt-4o")).toBe(true);
    expect(usesMaxCompletionTokens("openai", "gpt-3.5-turbo")).toBe(true);
  });

  it("detects newer models on openai_compatible gateways", () => {
    expect(usesMaxCompletionTokens("openai_compatible", "gpt-5-mini")).toBe(true);
    expect(usesMaxCompletionTokens("openai_compatible", "GPT-5")).toBe(true);
    expect(usesMaxCompletionTokens("openai_compatible", "o3-mini")).toBe(true);
    expect(usesMaxCompletionTokens("openai_compatible", "gpt-4.1")).toBe(true);
    expect(usesMaxCompletionTokens("openai_compatible", "openai/gpt-5-mini")).toBe(true);
  });

  it("keeps max_tokens for classic compatible models", () => {
    expect(usesMaxCompletionTokens("openai_compatible", "gpt-4o")).toBe(false);
    expect(usesMaxCompletionTokens("openai_compatible", "deepseek-chat")).toBe(false);
    expect(usesMaxCompletionTokens("openai_compatible", "qwen2.5")).toBe(false);
  });
});

describe("supportsReasoningEffort", () => {
  it("accepts adjustable reasoning models only", () => {
    for (const id of ["gpt-5-mini", "gpt-5-nano", "openai/gpt-5", "o3-mini"]) {
      expect(supportsReasoningEffort(id), id).toBe(true);
    }
    for (const id of ["gpt-4o", "gpt-4.1", "deepseek-chat", "gpt-5-chat-latest", "gpt-5-pro", "o1-mini"]) {
      expect(supportsReasoningEffort(id), id).toBe(false);
    }
  });
});

describe("supportsAnthropicEffort", () => {
  it("accepts Claude models that take output_config.effort", () => {
    for (const id of [
      "claude-fable-5-2",
      "claude-mythos-5-2",
      "claude-opus-5-5",
      "claude-opus-5",
      "claude-opus-4-8",
      "claude-opus-4-5",
      "claude-sonnet-5-5",
      "claude-sonnet-4-6",
      "claude-haiku-5-5",
      "anthropic.claude-opus-5-5",
    ]) {
      expect(supportsAnthropicEffort(id), id).toBe(true);
    }
    for (const id of [
      "claude-sonnet-4-5",
      "claude-sonnet-4-5-20250929",
      "claude-haiku-4-5",
      "claude-opus-4-1",
      "claude-opus-4-20250514",
      "claude-3-7-sonnet-20250219",
      "some-other-model",
    ]) {
      expect(supportsAnthropicEffort(id), id).toBe(false);
    }
  });
});

describe("chat Anthropic body", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function bodyFor(modelId: string, reasoningEffort?: "minimal" | "low" | "high") {
    const payload = JSON.stringify({ content: [{ type: "text", text: "{}" }], stop_reason: "end_turn" });
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      async () =>
        ({ ok: true, status: 200, json: async () => JSON.parse(payload), text: async () => payload }) as Response,
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "log").mockImplementation(() => {});
    await chat({
      runtime: runtime({ kind: "anthropic", modelId, baseUrl: "https://api.anthropic.com" }),
      reasoningEffort,
      messages: [{ role: "user", content: "hi" }],
    });
    return JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
  }

  it("sends effort in output_config only when asked and supported", async () => {
    expect((await bodyFor("claude-fable-5-2", "low")).output_config).toEqual({ effort: "low" });
    expect((await bodyFor("claude-opus-5-5", "high")).output_config).toEqual({ effort: "high" });
    expect((await bodyFor("claude-fable-5-2", "minimal")).output_config).toEqual({ effort: "low" });
    expect((await bodyFor("claude-fable-5-2")).output_config).toBeUndefined();
    expect((await bodyFor("claude-haiku-4-5", "low")).output_config).toBeUndefined();
  });
});

describe("chat OpenAI body", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function stubOk(content = "{}") {
    const payload = JSON.stringify({ choices: [{ message: { content } }] });
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => JSON.parse(payload),
          text: async () => payload,
        }) as Response,
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  function requestBody(fetchMock: ReturnType<typeof stubOk>) {
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init).toBeDefined();
    return JSON.parse(String(init?.body)) as Record<string, unknown>;
  }

  it("sends max_completion_tokens=10000 for openai kind and omits temperature", async () => {
    const fetchMock = stubOk('{"ok":true}');
    await chat({
      runtime: runtime({ kind: "openai", modelId: "gpt-5-mini" }),
      json: true,
      messages: [{ role: "user", content: "hi" }],
    });

    const body = requestBody(fetchMock);
    expect(body.max_completion_tokens).toBe(10000);
    expect(body.max_tokens).toBeUndefined();
    expect(body.temperature).toBeUndefined();
    expect(body.response_format).toEqual({ type: "json_object" });
  });

  it("sends max_tokens=10000 for classic openai_compatible models and omits temperature", async () => {
    const fetchMock = stubOk("{}");
    await chat({
      runtime: runtime({
        kind: "openai_compatible",
        modelId: "deepseek-chat",
        baseUrl: "https://api.deepseek.com",
      }),
      messages: [{ role: "user", content: "hi" }],
    });

    const body = requestBody(fetchMock);
    expect(body.max_tokens).toBe(10000);
    expect(body.max_completion_tokens).toBeUndefined();
    expect(body.temperature).toBeUndefined();
  });

  it("sends max_completion_tokens on compatible gateways for gpt-5", async () => {
    const fetchMock = stubOk("{}");
    await chat({
      runtime: runtime({
        kind: "openai_compatible",
        modelId: "openai/gpt-5-mini",
        baseUrl: "https://openrouter.ai/api/v1",
      }),
      messages: [{ role: "user", content: "hi" }],
    });

    const body = requestBody(fetchMock);
    expect(body.max_completion_tokens).toBe(10000);
    expect(body.max_tokens).toBeUndefined();
    expect(body.temperature).toBeUndefined();
  });

  it("sends reasoning_effort only when asked and supported", async () => {
    const effortFor = async (modelId: string, reasoningEffort?: "low") => {
      const fetchMock = stubOk();
      await chat({ runtime: runtime({ kind: "openai", modelId }), reasoningEffort, messages: [] });
      return requestBody(fetchMock).reasoning_effort;
    };
    expect(await effortFor("gpt-5-mini", "low")).toBe("low");
    expect(await effortFor("gpt-5-mini")).toBeUndefined();
    expect(await effortFor("gpt-4o", "low")).toBeUndefined();
  });

  it("surfaces provider errors with truncated detail", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 400,
        text: async () => `{"error":{"message":"${"x".repeat(500)}"}}`,
        json: async () => ({}),
      })),
    );

    await expect(
      chat({
        runtime: runtime({ kind: "openai", modelId: "gpt-5-mini", providerName: "OpenAI" }),
        messages: [{ role: "user", content: "hi" }],
      }),
    ).rejects.toThrow(/OpenAI failed \(400\):/);
  });
});

describe("normalizeOpenAiBase", () => {
  it("strips accidental chat/completions suffix", () => {
    expect(normalizeOpenAiBase("https://api.openai.com/v1/chat/completions")).toBe(
      "https://api.openai.com/v1",
    );
  });
});

describe("extractJsonObject", () => {
  it("parses fenced and raw JSON objects", () => {
    expect(extractJsonObject('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJsonObject('prefix {"b":2} suffix')).toEqual({ b: 2 });
  });

  it("throws when no object is present", () => {
    expect(() => extractJsonObject("no json here")).toThrow(/parseable JSON/);
  });
});

describe("anthropic urls", () => {
  it("builds models and messages urls from any base form", () => {
    for (const base of [
      "https://api.anthropic.com",
      "https://api.anthropic.com/",
      "https://api.anthropic.com/v1",
      "https://api.anthropic.com/v1/messages",
      "https://api.anthropic.com/v1/models",
    ]) {
      expect(anthropicModelsUrl(base)).toBe("https://api.anthropic.com/v1/models");
      expect(anthropicMessagesUrl(base)).toBe("https://api.anthropic.com/v1/messages");
    }
  });
});
