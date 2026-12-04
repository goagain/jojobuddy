import { ObjectId, type Collection } from "mongodb";
import { getDb } from "./db";
import { runOnce } from "./run-once";
import type { Job, JobSummary, Profile, ProfileBackup, ProfileSummary, SourceRecord } from "./entities";
import { deleteCraftsForJob, deleteCraftsForProfile, deleteCraftsForJobs } from "./craft-store";
import { normalizeCompanyName } from "./job-company";
import { normalizePostedAt } from "./parse-posted-at";
import { sortResumeByTime } from "./resume-factory";
import type { MasterResume } from "./schema";

type ProfileDoc = {
  _id?: ObjectId;
  userId: string;
  name: string;
  resume: MasterResume;
  sources: SourceRecord[];
  createdAt: Date;
  updatedAt: Date;
};

type ProfileBackupDoc = {
  _id?: ObjectId;
  userId: string;
  profileId: string;
  name: string;
  resume: MasterResume;
  savedAt: Date;
};

const MAX_PROFILE_BACKUPS = 20;

type JobDoc = {
  _id?: ObjectId;
  userId: string;
  title: string;
  company: string;
  location?: string;
  jobNumber?: string;
  sourceKind: "paste" | "url";
  sourceUrl?: string;
  sourceText: string;
  parsedText: string;
  requirements?: string[];
  keywords?: string[];
  postedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
};

function iso(date: Date) {
  return date.toISOString();
}

function excerpt(text: string) {
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.length > 160 ? `${compact.slice(0, 157)}…` : compact;
}

function toProfile(doc: ProfileDoc): Profile {
  if (!doc._id) throw new Error("Profile is missing id");
  return {
    id: doc._id.toHexString(),
    name: doc.name,
    resume: sortResumeByTime(doc.resume),
    sources: doc.sources ?? [],
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

function toJob(doc: JobDoc): Job {
  if (!doc._id) throw new Error("Job is missing id");
  return {
    id: doc._id.toHexString(),
    title: doc.title,
    company: doc.company,
    location: doc.location,
    jobNumber: doc.jobNumber,
    sourceKind: doc.sourceKind,
    sourceUrl: doc.sourceUrl,
    sourceText: doc.sourceText,
    parsedText: doc.parsedText,
    requirements: doc.requirements ?? [],
    keywords: doc.keywords ?? [],
    postedAt: doc.postedAt ? iso(doc.postedAt) : undefined,
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

async function profiles(): Promise<Collection<ProfileDoc>> {
  return (await getDb()).collection<ProfileDoc>("profiles");
}

async function profileBackups(): Promise<Collection<ProfileBackupDoc>> {
  return (await getDb()).collection<ProfileBackupDoc>("profile_backups");
}

async function jobs(): Promise<Collection<JobDoc>> {
  return (await getDb()).collection<JobDoc>("job_descriptions");
}

export async function ensureEntityIndexes() {
  return runOnce("entity-indexes", async () => {
    const profileCol = await profiles();
    const backupCol = await profileBackups();
    const jobCol = await jobs();
    await Promise.all([
      profileCol.createIndex({ userId: 1, updatedAt: -1 }),
      backupCol.createIndex({ userId: 1, profileId: 1, savedAt: -1 }),
      jobCol.createIndex({ userId: 1, updatedAt: -1 }),
      jobCol.createIndex({ userId: 1, createdAt: 1 }),
    ]);
  });
}

export async function listProfiles(userId: string): Promise<ProfileSummary[]> {
  const docs = await (await profiles())
    .aggregate<{
      _id: ObjectId;
      name: string;
      personName?: string;
      headline?: string;
      experienceCount: number;
      sourceCount: number;
      updatedAt: Date;
    }>([
      { $match: { userId } },
      { $sort: { updatedAt: -1 } },
      {
        $project: {
          name: 1,
          updatedAt: 1,
          personName: "$resume.identity.name",
          headline: "$resume.identity.headline",
          experienceCount: { $size: { $ifNull: ["$resume.experiences", []] } },
          sourceCount: { $size: { $ifNull: ["$sources", []] } },
        },
      },
    ])
    .toArray();

  return docs.map((doc) => ({
    id: doc._id.toHexString(),
    name: doc.name,
    personName: doc.personName ?? "",
    headline: doc.headline,
    experienceCount: doc.experienceCount,
    sourceCount: doc.sourceCount,
    updatedAt: iso(doc.updatedAt),
  }));
}

export async function getProfile(id: string, userId: string): Promise<Profile | null> {
  const doc = await (await profiles()).findOne({ _id: new ObjectId(id), userId });
  return doc ? toProfile(doc) : null;
}

export async function createProfile(
  userId: string,
  input: {
    name: string;
    resume: MasterResume;
    sources?: SourceRecord[];
  },
): Promise<Profile> {
  const now = new Date();
  const doc: ProfileDoc = {
    userId,
    name: input.name.trim() || input.resume.identity.name || "Untitled profile",
    resume: sortResumeByTime(input.resume),
    sources: input.sources ?? [],
    createdAt: now,
    updatedAt: now,
  };
  const result = await (await profiles()).insertOne(doc);
  return toProfile({ ...doc, _id: result.insertedId });
}

export async function updateProfile(
  userId: string,
  id: string,
  patch: { name?: string; resume?: MasterResume; sources?: SourceRecord[] },
): Promise<Profile | null> {
  const $set: Partial<ProfileDoc> = { updatedAt: new Date() };
  if (patch.name !== undefined) $set.name = patch.name.trim();
  if (patch.resume !== undefined) $set.resume = sortResumeByTime(patch.resume);
  if (patch.sources !== undefined) $set.sources = patch.sources;
  const result = await (await profiles()).findOneAndUpdate(
    { _id: new ObjectId(id), userId },
    { $set },
    { returnDocument: "after" },
  );
  return result ? toProfile(result) : null;
}

export async function listProfileBackups(userId: string, profileId: string): Promise<ProfileBackup[]> {
  const docs = await (await profileBackups())
    .find({ userId, profileId })
    .project<{ _id: ObjectId; name: string; savedAt: Date }>({ name: 1, savedAt: 1 })
    .sort({ savedAt: -1 })
    .toArray();
  return docs.map((doc) => ({ id: doc._id.toHexString(), name: doc.name, savedAt: iso(doc.savedAt) }));
}

export async function getProfileBackup(
  userId: string,
  profileId: string,
  backupId: string,
): Promise<{ name: string; resume: MasterResume } | null> {
  const doc = await (await profileBackups()).findOne({ _id: new ObjectId(backupId), userId, profileId });
  return doc ? { name: doc.name, resume: doc.resume } : null;
}

/**
 * Save a backup of `current`, then write the new resume. Returns null without writing
 * if the profile changed after `current` was read.
 */
export async function replaceResumeWithBackup(
  userId: string,
  current: Profile,
  next: { name?: string; resume: MasterResume },
): Promise<{ profile: Profile; backupId: string } | null> {
  const backups = await profileBackups();
  const { insertedId } = await backups.insertOne({
    userId,
    profileId: current.id,
    name: current.name,
    resume: current.resume,
    savedAt: new Date(),
  });
  const updated = await (await profiles()).findOneAndUpdate(
    { _id: new ObjectId(current.id), userId, updatedAt: new Date(current.updatedAt) },
    { $set: { name: next.name?.trim() || current.name, resume: sortResumeByTime(next.resume), updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!updated) {
    await backups.deleteOne({ _id: insertedId });
    return null;
  }
  const stale = (await listProfileBackups(userId, current.id)).slice(MAX_PROFILE_BACKUPS);
  if (stale.length) await backups.deleteMany({ _id: { $in: stale.map((item) => new ObjectId(item.id)) } });
  return { profile: toProfile(updated), backupId: insertedId.toHexString() };
}

export async function deleteProfile(userId: string, id: string): Promise<boolean> {
  const result = await (await profiles()).deleteOne({ _id: new ObjectId(id), userId });
  if (result.deletedCount > 0) {
    await deleteCraftsForProfile(id);
    await (await profileBackups()).deleteMany({ userId, profileId: id });
  }
  return result.deletedCount > 0;
}

export async function listJobs(userId: string): Promise<JobSummary[]> {
  const docs = await (await jobs())
    .aggregate<{
      _id: ObjectId;
      title: string;
      company: string;
      location?: string;
      jobNumber?: string;
      sourceKind: "paste" | "url";
      sourceUrl?: string;
      postedAt?: Date;
      createdAt: Date;
      updatedAt: Date;
      excerptSource: string;
    }>([
      { $match: { userId } },
      { $sort: { updatedAt: -1 } },
      {
        $project: {
          title: 1,
          company: 1,
          location: 1,
          jobNumber: 1,
          sourceKind: 1,
          sourceUrl: 1,
          postedAt: 1,
          createdAt: 1,
          updatedAt: 1,
          excerptSource: {
            $substrCP: [
              {
                $cond: [
                  { $gt: [{ $strLenCP: { $ifNull: ["$parsedText", ""] } }, 0] },
                  { $ifNull: ["$parsedText", ""] },
                  { $ifNull: ["$sourceText", ""] },
                ],
              },
              0,
              160,
            ],
          },
        },
      },
    ])
    .toArray();

  return docs.map((doc) => ({
    id: doc._id.toHexString(),
    title: doc.title,
    company: doc.company,
    location: doc.location,
    jobNumber: doc.jobNumber,
    sourceKind: doc.sourceKind,
    sourceUrl: doc.sourceUrl,
    excerpt: excerpt(doc.excerptSource),
    postedAt: doc.postedAt ? iso(doc.postedAt) : undefined,
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  }));
}

export async function listUrlJobs(userId: string): Promise<Job[]> {
  const docs = await (await jobs())
    .find({
      userId,
      sourceKind: "url",
      sourceUrl: { $type: "string", $ne: "" },
    })
    .sort({ updatedAt: -1 })
    .toArray();
  return docs.map(toJob);
}

export async function getJob(id: string, userId: string): Promise<Job | null> {
  const doc = await (await jobs()).findOne({ _id: new ObjectId(id), userId });
  return doc ? toJob(doc) : null;
}

export async function createJob(
  userId: string,
  input: {
    title: string;
    company?: string;
    location?: string;
    jobNumber?: string;
    sourceKind: "paste" | "url";
    sourceUrl?: string;
    sourceText: string;
    parsedText: string;
    requirements?: string[];
    keywords?: string[];
    postedAt?: string;
  },
): Promise<Job> {
  const now = new Date();
  const parsedText = input.parsedText.trim();
  const postedAt = normalizePostedAt(input.postedAt);
  const doc: JobDoc = {
    userId,
    title: input.title.trim() || "Untitled job",
    company: normalizeCompanyName(input.company?.trim() ?? ""),
    location: input.location?.trim(),
    jobNumber: input.jobNumber?.trim() || undefined,
    sourceKind: input.sourceKind,
    sourceUrl: input.sourceUrl,
    sourceText: input.sourceText,
    parsedText,
    requirements: input.requirements?.map((item) => item.trim()).filter(Boolean),
    keywords: input.keywords?.map((item) => item.trim()).filter(Boolean),
    postedAt: postedAt ? new Date(postedAt) : undefined,
    createdAt: now,
    updatedAt: now,
  };
  const result = await (await jobs()).insertOne(doc);
  return toJob({ ...doc, _id: result.insertedId });
}

export async function updateJob(
  userId: string,
  id: string,
  patch: Partial<Omit<Job, "id" | "createdAt" | "updatedAt">>,
): Promise<Job | null> {
  const $set: Partial<JobDoc> = { updatedAt: new Date() };
  if (patch.title !== undefined) $set.title = patch.title.trim();
  if (patch.company !== undefined) $set.company = normalizeCompanyName(patch.company.trim());
  if (patch.location !== undefined) $set.location = patch.location;
  if (patch.jobNumber !== undefined) $set.jobNumber = patch.jobNumber.trim() || undefined;
  if (patch.sourceKind !== undefined) $set.sourceKind = patch.sourceKind;
  if (patch.sourceUrl !== undefined) $set.sourceUrl = patch.sourceUrl;
  if (patch.sourceText !== undefined) $set.sourceText = patch.sourceText;
  if (patch.parsedText !== undefined) $set.parsedText = patch.parsedText.trim();
  if (patch.requirements !== undefined) {
    $set.requirements = patch.requirements.map((item) => item.trim()).filter(Boolean);
  }
  if (patch.keywords !== undefined) {
    $set.keywords = patch.keywords.map((item) => item.trim()).filter(Boolean);
  }
  if (patch.postedAt !== undefined) {
    const postedAt = normalizePostedAt(patch.postedAt);
    $set.postedAt = postedAt ? new Date(postedAt) : undefined;
  }
  const result = await (await jobs()).findOneAndUpdate(
    { _id: new ObjectId(id), userId },
    { $set },
    { returnDocument: "after" },
  );
  return result ? toJob(result) : null;
}

export async function deleteJob(userId: string, id: string): Promise<boolean> {
  const result = await (await jobs()).deleteOne({ _id: new ObjectId(id), userId });
  if (result.deletedCount > 0) await deleteCraftsForJob(id);
  return result.deletedCount > 0;
}

export const STALE_JOB_DAYS = 30;

export async function deleteJobsOlderThan(userId: string, olderThanDays: number): Promise<number> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - olderThanDays);
  const col = await jobs();
  const stale = await col
    .find({ userId, createdAt: { $lt: cutoff } }, { projection: { _id: 1 } })
    .toArray();
  if (stale.length === 0) return 0;
  const ids = stale.map((doc) => doc._id!.toHexString());
  await deleteCraftsForJobs(ids);
  const result = await col.deleteMany({ userId, createdAt: { $lt: cutoff } });
  return result.deletedCount;
}

export async function entityCounts(userId: string) {
  const [profileCount, jobCount] = await Promise.all([
    (await profiles()).countDocuments({ userId }),
    (await jobs()).countDocuments({ userId }),
  ]);
  return { profiles: profileCount, jobs: jobCount };
}
