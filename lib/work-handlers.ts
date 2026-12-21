import { saveCraftedResume } from "./craft-store";
import { createJob, getJob, getProfile } from "./entity-store";
import { fetchJobPage } from "./extract-url";
import { pickParseRuntime, resolveRuntime } from "./llm-store";
import { analyzeJobDescription } from "./parse-job";
import {
  resolveJobFields,
} from "./job-fields";
import { structureResume } from "./parse-resume";
import { isConsentBoilerplate } from "./playwright-page";
import { uid } from "./resume-factory";
import { crawlSavedInterview } from "./interview/run";
import { crawlSavedBoard, discoverSavedBoard, scoreSavedBoard } from "./job-boards/run";
import { workPriority } from "./work-types";
import type { WorkJobDoc } from "./work-store";
import { hasHigherPriorityQueued, releaseForHigherPriority, saveCraftPartial, updateWorkProgress } from "./work-store";
import { craftResume } from "./workflow";
import { refreshUserJobs } from "./refresh-jobs";

export async function runWorkJob(job: WorkJobDoc): Promise<unknown> {
  const id = job._id?.toHexString();
  if (!id) throw new Error("Work job is missing id");
  if (!job.userId) throw new Error("Work job is missing userId");

  if (job.type === "parse_url") {
    return parseJobUrl(id, job.userId, job.payload.url);
  }

  if (job.type === "import_job") {
    const { payload } = job;
    const fields =
      "url" in payload
        ? await parseJobUrl(id, job.userId, payload.url)
        : await parseJobText(id, job.userId, payload.text);
    const saved = await createJob(job.userId, fields);
    return { id: saved.id, title: saved.title, company: saved.company, location: saved.location };
  }

  if (job.type === "analyze_job") {
    const payload = job.payload;
    await updateWorkProgress(id, { step: "Analyzing requirements and keywords", percent: 30 });
    const runtime = await pickParseRuntime(job.userId, payload.modelId || undefined);
    const insights = await analyzeJobDescription(payload.text, runtime, {
      sourceUrl: payload.sourceUrl,
    });
    return insights;
  }

  if (job.type === "refresh_jobs") {
    const payload = job.payload;
    await updateWorkProgress(id, { step: "Loading URL jobs", percent: 5 });
    const runtime = await pickParseRuntime(job.userId);
    const result = await refreshUserJobs(job.userId, runtime, async (step, percent) => {
      await updateWorkProgress(id, { step, percent });
    }, {
      jobIds: payload.jobIds,
      nextIndex: payload.nextIndex,
      shouldYield: () => hasHigherPriorityQueued(workPriority(job.type)),
      onYield: (state) =>
        releaseForHigherPriority(id, job.type, state, {
          step: "Paused — job import and resume craft go first",
          percent: 0,
        }),
    });
    return result;
  }

  if (job.type === "discover_board") {
    const payload = job.payload;
    return discoverSavedBoard(payload.boardId, job.userId, async (step, percent) => {
      await updateWorkProgress(id, { step, percent });
    });
  }

  if (job.type === "crawl_board") {
    const payload = job.payload;
    return crawlSavedBoard(
      payload.boardId,
      job.userId,
      payload.query,
      payload.profileId,
      async (step, percent) => {
        await updateWorkProgress(id, { step, percent });
      },
      boardPriorityControl(job, id),
    );
  }

  if (job.type === "crawl_interview") {
    const payload = job.payload;
    return crawlSavedInterview(payload.digestId, job.userId, async (step, percent) => {
      await updateWorkProgress(id, { step, percent });
    });
  }

  if (job.type === "score_board") {
    const payload = job.payload;
    return scoreSavedBoard(
      payload.boardId,
      job.userId,
      payload.profileId,
      async (step, percent) => {
        await updateWorkProgress(id, { step, percent });
      },
      boardPriorityControl(job, id),
    );
  }

  if (job.type === "parse_resume") {
    const payload = job.payload;
    await updateWorkProgress(id, { step: "Model structuring resume", percent: 30 });
    const runtime = await pickParseRuntime(job.userId, payload.modelId || undefined);
    const resume = await structureResume(payload.text, runtime);
    return {
      resume,
      source: {
        id: uid(),
        kind: payload.kind,
        filename: payload.filename,
        mimeType: payload.mimeType,
        text: payload.text,
        createdAt: new Date().toISOString(),
      },
    };
  }

  if (job.type === "craft") {
    const payload = job.payload;
    await updateWorkProgress(id, { step: "Loading profile and job", percent: 8 });
    const userId = job.userId;
    const [profile, jobDesc, generator, judge] = await Promise.all([
      getProfile(payload.profileId, userId),
      getJob(payload.jobId, userId),
      resolveRuntime(userId, payload.generatorModelId),
      resolveRuntime(userId, payload.judgeModelId),
    ]);
    if (!profile) throw new Error("Profile not found");
    if (!jobDesc) throw new Error("Job not found");
    if (
      isConsentBoilerplate(jobDesc.parsedText) ||
      (generator.kind !== "mock" && !jobDesc.requirements?.length && !jobDesc.keywords?.length)
    ) {
      throw new Error("This job has no usable description. Import it again by pasting the JD text.");
    }
    const result = await craftResume({
      masterResume: profile.resume,
      jobDescription: jobDesc.parsedText,
      jobLocation: jobDesc.location,
      jobTitle: jobDesc.title,
      jobKeywords: jobDesc.keywords,
      generator,
      judge,
      options: payload.options,
      onProgress: (progress) => updateWorkProgress(id, progress),
      onPartial: (partial) => saveCraftPartial(id, partial),
    });
    await saveCraftedResume({
      userId: job.userId,
      profileId: profile.id,
      jobId: jobDesc.id,
      profileName: profile.name,
      personName: profile.resume.identity.name,
      jobTitle: jobDesc.title,
      jobCompany: jobDesc.company,
      result,
    });
    return {
      ...result,
      profile: { id: profile.id, name: profile.name },
      job: { id: jobDesc.id, title: jobDesc.title, company: jobDesc.company },
    };
  }

  const unhandled: never = job;
  throw new Error(`Unknown work type: ${(unhandled as WorkJobDoc).type}`);
}

async function parseJobUrl(workId: string, userId: string, url: string) {
  await updateWorkProgress(workId, { step: "Fetching job page", percent: 20 });
  const page = await fetchJobPage(url);
  await updateWorkProgress(workId, { step: "Analyzing requirements and keywords", percent: 55 });
  const runtime = await pickParseRuntime(userId);
  const insights = await analyzeJobDescription(page.text, runtime, { sourceUrl: page.url });
  await updateWorkProgress(workId, { step: "Cleaning job text", percent: 90 });
  const fields = resolveJobFields(insights, {
    title: page.title,
    company: page.company,
    location: page.location,
    postedAt: page.postedAt,
    sourceUrl: page.url,
  });
  return {
    title: fields.title,
    company: fields.company,
    location: fields.location,
    jobNumber: fields.jobNumber,
    postedAt: fields.postedAt,
    sourceKind: "url" as const,
    sourceUrl: page.url,
    sourceText: page.text,
    parsedText: page.text,
    requirements: fields.requirements,
    keywords: fields.keywords,
  };
}

async function parseJobText(workId: string, userId: string, raw: string) {
  const text = raw.trim();
  if (text.length < 40) throw new Error("Job description text is too short");
  await updateWorkProgress(workId, { step: "Analyzing requirements and keywords", percent: 30 });
  const runtime = await pickParseRuntime(userId);
  const fields = resolveJobFields(await analyzeJobDescription(text, runtime));
  return {
    title: fields.title,
    company: fields.company,
    location: fields.location,
    jobNumber: fields.jobNumber,
    postedAt: fields.postedAt,
    sourceKind: "paste" as const,
    sourceText: text,
    parsedText: text,
    requirements: fields.requirements,
    keywords: fields.keywords,
  };
}

function boardPriorityControl(
  job: Extract<WorkJobDoc, { type: "crawl_board" | "score_board" }>,
  id: string,
) {
  return {
    resumeScoring: job.payload.resumeScoring,
    shouldYield: () => hasHigherPriorityQueued(workPriority(job.type)),
    pause: (step: string, percent: number) =>
      releaseForHigherPriority(id, job.type, { ...job.payload, resumeScoring: true }, { step, percent }),
  };
}
