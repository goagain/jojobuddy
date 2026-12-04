import { createHash, randomBytes } from "node:crypto";
import { ObjectId, type Collection } from "mongodb";
import { getDb } from "./db";
import { runOnce } from "./run-once";

const TOKEN_PREFIX = "jojo_";
const TOKEN_DAYS = 365;
const LAST_USED_INTERVAL_MS = 60_000;

/** Personal access token for AI clients. Only the hash is stored. */
type ApiTokenDoc = {
  _id?: ObjectId;
  userId: string;
  name: string;
  tokenHash: string;
  hint: string;
  createdAt: Date;
  expiresAt: Date;
  lastUsedAt?: Date;
};

export type PublicApiToken = {
  id: string;
  name: string;
  hint: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt?: string;
};

async function tokens(): Promise<Collection<ApiTokenDoc>> {
  return (await getDb()).collection<ApiTokenDoc>("api_tokens");
}

export async function ensureTokenIndexes() {
  return runOnce("token-indexes", async () => {
    const col = await tokens();
    await Promise.all([
      col.createIndex({ tokenHash: 1 }, { unique: true }),
      col.createIndex({ userId: 1, createdAt: -1 }),
      col.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]);
  });
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function toPublic(doc: ApiTokenDoc): PublicApiToken {
  if (!doc._id) throw new Error("Token is missing id");
  return {
    id: doc._id.toHexString(),
    name: doc.name,
    hint: doc.hint,
    createdAt: doc.createdAt.toISOString(),
    expiresAt: doc.expiresAt.toISOString(),
    lastUsedAt: doc.lastUsedAt?.toISOString(),
  };
}

export async function listApiTokens(userId: string): Promise<PublicApiToken[]> {
  const docs = await (await tokens()).find({ userId }).sort({ createdAt: -1 }).toArray();
  return docs.map(toPublic);
}

/** The plain token is returned here once and cannot be read again. */
export async function createApiToken(
  userId: string,
  name: string,
): Promise<{ token: string; record: PublicApiToken }> {
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const now = new Date();
  const doc: ApiTokenDoc = {
    userId,
    name: name.trim(),
    tokenHash: hashToken(token),
    hint: `${TOKEN_PREFIX}…${token.slice(-4)}`,
    createdAt: now,
    expiresAt: new Date(now.getTime() + TOKEN_DAYS * 24 * 60 * 60 * 1000),
  };
  const result = await (await tokens()).insertOne(doc);
  return { token, record: toPublic({ ...doc, _id: result.insertedId }) };
}

export async function deleteApiToken(userId: string, id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const result = await (await tokens()).deleteOne({ _id: new ObjectId(id), userId });
  return result.deletedCount > 0;
}

/** Resolve an `Authorization: Bearer` header to its owner. */
export async function userIdFromBearer(header: string | null): Promise<string | null> {
  const token = header?.match(/^Bearer +([A-Za-z0-9_-]+)$/i)?.[1];
  if (!token?.startsWith(TOKEN_PREFIX)) return null;
  const col = await tokens();
  const now = new Date();
  const doc = await col.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: now } });
  if (!doc) return null;
  if (!doc.lastUsedAt || now.getTime() - doc.lastUsedAt.getTime() > LAST_USED_INTERVAL_MS) {
    await col.updateOne({ _id: doc._id }, { $set: { lastUsedAt: now } });
  }
  return doc.userId;
}
