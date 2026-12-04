import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicModel } from "./llm-types";

const mocks = vi.hoisted(() => ({
  userIdFromBearer: vi.fn(),
  listProfiles: vi.fn(),
  getProfile: vi.fn(),
  getProfileBackup: vi.fn(),
  listProfileBackups: vi.fn(),
  replaceResumeWithBackup: vi.fn(),
  listJobs: vi.fn(),
  getJob: vi.fn(),
  getCraftedResume: vi.fn(),
  listModels: vi.fn(),
  enqueueWork: vi.fn(),
  getWork: vi.fn(),
  isWorkerOnline: vi.fn(),
  listActiveCraftJobs: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ appOrigin: () => "http://jojo.test" }));
vi.mock("@/lib/token-store", () => ({ userIdFromBearer: mocks.userIdFromBearer }));
vi.mock("./entity-store", () => ({
  listProfiles: mocks.listProfiles,
  getProfile: mocks.getProfile,
  getProfileBackup: mocks.getProfileBackup,
  listProfileBackups: mocks.listProfileBackups,
  replaceResumeWithBackup: mocks.replaceResumeWithBackup,
  listJobs: mocks.listJobs,
  getJob: mocks.getJob,
}));
vi.mock("./craft-store", () => ({ getCraftedResume: mocks.getCraftedResume }));
vi.mock("./llm-store", () => ({ listModels: mocks.listModels }));
vi.mock("./work-store", () => ({
  enqueueWork: mocks.enqueueWork,
  getWork: mocks.getWork,
  isWorkerOnline: mocks.isWorkerOnline,
  listActiveCraftJobs: mocks.listActiveCraftJobs,
}));

import { POST } from "../app/api/mcp/route";
import { pickModel } from "./mcp-server";
import { masterResumeSchema } from "./schema";

const PROFILE = "a".repeat(24);
const JOB = "b".repeat(24);
const TASK = "c".repeat(24);
const model = (id: string, kind: PublicModel["kind"]) => ({ id, kind, label: id, modelId: `${id}-id` }) as PublicModel;

async function connect() {
  const client = new Client({ name: "test", version: "1.0.0" }, { versionNegotiation: { mode: "auto" } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://jojo.test/api/mcp"), {
      fetch: (url, init) => POST(new Request(url, init)),
      requestInit: { headers: { Authorization: "Bearer jojo_x" } },
    }),
  );
  return client;
}

async function call(name: string, args: Record<string, unknown> = {}) {
  const client = await connect();
  const result = await client.callTool({ name, arguments: args });
  await client.close();
  const text = (result.content as { text: string }[])[0].text;
  return { isError: Boolean(result.isError), text, data: result.isError ? null : JSON.parse(text) };
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.userIdFromBearer.mockResolvedValue("user-1");
  mocks.isWorkerOnline.mockResolvedValue(true);
  mocks.listActiveCraftJobs.mockResolvedValue([]);
  mocks.listModels.mockResolvedValue([model("demo", "mock"), model("claude", "anthropic")]);
  mocks.getProfile.mockResolvedValue({ id: PROFILE });
  mocks.getJob.mockResolvedValue({ id: JOB, title: "SRE", sourceText: "raw", parsedText: "jd" });
  mocks.enqueueWork.mockResolvedValue({ id: TASK, status: "queued" });
});

describe("/api/mcp", () => {
  it("rejects requests without a valid token", async () => {
    mocks.userIdFromBearer.mockResolvedValue(null);
    const response = await POST(new Request("http://jojo.test/api/mcp", { method: "POST", body: "{}" }));
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("Bearer");
  });

  it("rejects browser requests from another site", async () => {
    const response = await POST(
      new Request("http://jojo.test/api/mcp", { method: "POST", body: "{}", headers: { Origin: "https://evil.test" } }),
    );
    expect(response.status).toBe(403);
    expect(mocks.userIdFromBearer).not.toHaveBeenCalled();
  });

  it("offers exactly the ten tools", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    await client.close();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "craft_resume",
      "get_crafted_resume",
      "get_job",
      "get_profile",
      "get_task_status",
      "import_job",
      "list_jobs",
      "list_profiles",
      "restore_profile",
      "update_profile",
    ]);
  });

  it("reads only the token owner's data", async () => {
    const { data } = await call("get_job", { jobId: JOB });
    expect(mocks.getJob).toHaveBeenCalledWith(JOB, "user-1");
    expect(data).toMatchObject({ title: "SRE", description: "jd", truncated: false });
    expect(data).not.toHaveProperty("sourceText");
  });

  it("filters jobs by text", async () => {
    mocks.listJobs.mockResolvedValue([
      { id: "1", title: "SRE", company: "Snap" },
      { id: "2", title: "Designer", company: "Apple", location: "Austin" },
    ]);
    expect((await call("list_jobs", { query: "austin" })).data).toMatchObject({ total: 1, jobs: [{ id: "2" }] });
  });

  it("rejects malformed ids and ambiguous imports before touching data", async () => {
    expect((await call("get_job", { jobId: "nope" })).isError).toBe(true);
    expect((await call("import_job", {})).isError).toBe(true);
    expect((await call("import_job", { url: "file:///etc/passwd" })).isError).toBe(true);
    expect(mocks.getJob).not.toHaveBeenCalled();
    expect(mocks.enqueueWork).not.toHaveBeenCalled();
  });

  it("queues an import for the token owner", async () => {
    const { data } = await call("import_job", { url: "https://jobs.example.com/1" });
    expect(mocks.enqueueWork).toHaveBeenCalledWith({
      userId: "user-1",
      type: "import_job",
      payload: { url: "https://jobs.example.com/1" },
    });
    expect(data.taskId).toBe(TASK);
  });

  it("queues a craft with the first real model by default", async () => {
    const { data } = await call("craft_resume", { profileId: PROFILE, jobId: JOB });
    expect(mocks.enqueueWork).toHaveBeenCalledWith({
      userId: "user-1",
      type: "craft",
      payload: { profileId: PROFILE, jobId: JOB, generatorModelId: "claude", judgeModelId: "claude" },
    });
    expect(data.taskId).toBe(TASK);
  });

  it("keeps manual edits unless the caller confirms", async () => {
    mocks.getCraftedResume.mockResolvedValue({ result: { editedMarkdown: "# mine" } });
    const refused = await call("craft_resume", { profileId: PROFILE, jobId: JOB });
    expect(refused.text).toContain("overwriteEdits");
    expect(mocks.enqueueWork).not.toHaveBeenCalled();

    await call("craft_resume", { profileId: PROFILE, jobId: JOB, overwriteEdits: true });
    expect(mocks.enqueueWork).toHaveBeenCalledOnce();
  });

  it("returns the running craft instead of paying for a second one", async () => {
    mocks.listActiveCraftJobs.mockResolvedValue([{ id: TASK, status: "running", profileId: PROFILE, jobId: JOB }]);
    const { data } = await call("craft_resume", { profileId: PROFILE, jobId: JOB });
    expect(data).toMatchObject({ taskId: TASK, alreadyRunning: true });
    expect(mocks.enqueueWork).not.toHaveBeenCalled();
  });

  it("reports craft scores and hides other task types", async () => {
    mocks.getWork.mockResolvedValue({
      id: TASK,
      type: "craft",
      status: "succeeded",
      result: { judgment: { overall: 91, rank: "S" }, rounds: ["big"], profile: { id: PROFILE }, job: { id: JOB } },
    });
    const { data } = await call("get_task_status", { taskId: TASK });
    expect(data).toMatchObject({ profileId: PROFILE, jobId: JOB, score: { overall: 91, rank: "S" } });
    expect(data).not.toHaveProperty("rounds");

    mocks.getWork.mockResolvedValue({ id: TASK, type: "crawl_interview", status: "succeeded", result: {} });
    expect((await call("get_task_status", { taskId: TASK })).isError).toBe(true);
  });

  it("returns the user's manual edit when there is one", async () => {
    mocks.getCraftedResume.mockResolvedValue({
      result: {
        resumeMarkdown: "# old",
        editedMarkdown: "# mine",
        judgment: { overall: 88, rank: "A", atsKeywords: { hit: [], missed: [] }, summary: "" },
      },
    });
    const { data } = await call("get_crafted_resume", { profileId: PROFILE, jobId: JOB });
    expect(data).toMatchObject({ resumeMarkdown: "# mine", editedByUser: true });
  });
});

describe("master resume edits", () => {
  const updatedAt = "2026-12-04T00:00:00.000Z";
  const resume = masterResumeSchema.parse({
    identity: { name: "Jo", email: "jo@example.com", links: [{ label: "Site", url: "https://jo.test" }] },
    skills: [{ category: "Languages", items: ["Go"] }],
    experiences: [{ id: "e1", company: "Acme", title: "SRE" }],
  });
  const profile = { id: PROFILE, name: "Main", updatedAt, resume };

  beforeEach(() => {
    mocks.getProfile.mockResolvedValue(profile);
    mocks.listProfileBackups.mockResolvedValue([]);
    mocks.replaceResumeWithBackup.mockImplementation(async (_user, current, next) => ({
      profile: { ...current, ...next, name: next.name ?? current.name },
      backupId: TASK,
    }));
  });

  it("changes only the sections and identity fields that were sent", async () => {
    const { data } = await call("update_profile", {
      profileId: PROFILE,
      updatedAt,
      resume: { identity: { headline: "AI Engineer" }, skills: [{ category: "AI", items: ["Agents"] }] },
    });
    expect(mocks.replaceResumeWithBackup).toHaveBeenCalledWith("user-1", profile, expect.anything());
    expect(data.backupId).toBe(TASK);
    expect(data.resume).toEqual({
      ...resume,
      identity: { ...resume.identity, headline: "AI Engineer" },
      skills: [{ category: "AI", items: ["Agents"] }],
    });
  });

  it("refuses stale, empty, and misspelled edits without writing", async () => {
    const stale = await call("update_profile", { profileId: PROFILE, updatedAt: "old", resume: { skills: [] } });
    expect(stale.text).toContain("get_profile again");
    expect((await call("update_profile", { profileId: PROFILE, updatedAt, resume: {} })).isError).toBe(true);
    expect((await call("update_profile", { profileId: PROFILE, updatedAt, resume: { skill: [] } })).isError).toBe(true);
    expect(mocks.replaceResumeWithBackup).not.toHaveBeenCalled();
  });

  it("reports an edit that lost a race", async () => {
    mocks.replaceResumeWithBackup.mockResolvedValue(null);
    const lost = await call("update_profile", { profileId: PROFILE, updatedAt, resume: { softSkills: ["Mentoring"] } });
    expect(lost.text).toContain("get_profile again");
  });

  it("restores a backup that belongs to the profile", async () => {
    const backup = { name: "Before", resume: { ...resume, skills: [] } };
    mocks.getProfileBackup.mockResolvedValueOnce(backup).mockResolvedValueOnce(null);
    const args = { profileId: PROFILE, updatedAt, backupId: JOB };
    expect((await call("restore_profile", args)).data).toMatchObject({ name: "Before", resume: { skills: [] } });
    expect(mocks.getProfileBackup).toHaveBeenCalledWith("user-1", PROFILE, JOB);
    expect((await call("restore_profile", args)).text).toContain("Backup not found");
  });
});

describe("pickModel", () => {
  it("matches by name and lists the choices when nothing matches", () => {
    const models = [model("demo", "mock"), model("claude", "anthropic")];
    expect(pickModel(models, "CLAUDE-ID").id).toBe("claude");
    expect(() => pickModel(models, "gpt")).toThrow("Available: demo, claude");
    expect(pickModel(models, "demo").id).toBe("demo");
    expect(() => pickModel([model("demo", "mock")])).toThrow("No models available");
  });
});
