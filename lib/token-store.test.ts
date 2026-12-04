import { beforeEach, describe, expect, it, vi } from "vitest";

const col = vi.hoisted(() => ({ insertOne: vi.fn(), findOne: vi.fn(), updateOne: vi.fn() }));
vi.mock("./db", () => ({ getDb: async () => ({ collection: () => col }) }));

import { createApiToken, userIdFromBearer } from "./token-store";

describe("access tokens", () => {
  beforeEach(() => {
    for (const mock of Object.values(col)) mock.mockReset();
    col.insertOne.mockResolvedValue({ insertedId: { toHexString: () => "id" } });
  });

  it("stores a hash, never the token, and finds the owner by that hash", async () => {
    const { token, record } = await createApiToken("user-1", " Laptop ");
    const doc = col.insertOne.mock.calls[0][0];
    expect(JSON.stringify([doc, record])).not.toContain(token);
    expect(record.name).toBe("Laptop");

    col.findOne.mockResolvedValue({ ...doc, _id: "id" });
    expect(await userIdFromBearer(`Bearer ${token}`)).toBe("user-1");
    expect(col.findOne).toHaveBeenCalledWith({ tokenHash: doc.tokenHash, expiresAt: { $gt: expect.any(Date) } });
    expect(col.updateOne).toHaveBeenCalledOnce();
  });

  it("rejects missing, malformed, and unknown tokens", async () => {
    col.findOne.mockResolvedValue(null);
    expect(await userIdFromBearer(null)).toBeNull();
    expect(await userIdFromBearer("Basic jojo_x")).toBeNull();
    expect(await userIdFromBearer("Bearer other")).toBeNull();
    expect(col.findOne).not.toHaveBeenCalled();
    expect(await userIdFromBearer("Bearer jojo_unknown")).toBeNull();
  });
});
