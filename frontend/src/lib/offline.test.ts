import "fake-indexeddb/auto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  createRecord,
  deleteRecord,
  listRecords,
  updateRecord,
  type ApiRecord
} from "./api";
import {
  clearAccount,
  forcePendingUpdates,
  pendingCount,
  queueCreate,
  queueDelete,
  queueUpdate,
  readCachedRecords,
  replaceServerRecords,
  resetOfflineDb,
  syncOutbox
} from "./offline";
import type { Session } from "./session";

vi.mock("./api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api")>();
  return {
    ...actual,
    createRecord: vi.fn(),
    updateRecord: vi.fn(),
    deleteRecord: vi.fn(),
    listRecords: vi.fn()
  };
});

const ACCOUNT = "+221770000001";
const OTHER = "+221770000002";

function session(token: string | null = "token"): Session {
  return {
    token,
    vaultKey: {} as CryptoKey,
    dek: {} as CryptoKey,
    account: {
      phone: ACCOUNT,
      authSalt: "auth-salt",
      kdfSalt: "kdf-salt",
      wrappedDek: "wrapped",
      recordKey: null
    }
  };
}

function row(id: string, overrides: Partial<ApiRecord> = {}): ApiRecord {
  return {
    id,
    type: "allergy",
    iv: "iv",
    ciphertext: "ct",
    version: 1,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides
  };
}

beforeEach(async () => {
  vi.mocked(createRecord).mockReset();
  vi.mocked(updateRecord).mockReset();
  vi.mocked(deleteRecord).mockReset();
  vi.mocked(listRecords).mockReset();
  await resetOfflineDb();
});

afterEach(async () => {
  await resetOfflineDb();
});

describe("offline cache", () => {
  it("keeps pending rows when server rows are merged", async () => {
    await replaceServerRecords(ACCOUNT, [row("srv-1")]);
    const created = await queueCreate(ACCOUNT, "allergy", { iv: "iv-2", ciphertext: "ct-2" });

    const merged = await replaceServerRecords(ACCOUNT, [row("srv-1", { ciphertext: "ct-1b" })]);
    const ids = merged.map((item) => item.id).sort();

    expect(ids).toEqual(["srv-1", created.id].sort());
    expect(merged.find((item) => item.id === "srv-1")?.ciphertext).toBe("ct-1b");
    expect(merged.find((item) => item.id === created.id)?.pending).toBe("create");
  });

  it("clears only the requested account", async () => {
    await replaceServerRecords(ACCOUNT, [row("srv-1")]);
    await replaceServerRecords(OTHER, [row("srv-2")]);
    await clearAccount(ACCOUNT);

    expect(await readCachedRecords(ACCOUNT)).toEqual([]);
    expect((await readCachedRecords(OTHER)).map((item) => item.id)).toEqual(["srv-2"]);
  });
});

describe("offline queue", () => {
  it("coalesces an edit into a pending create", async () => {
    const created = await queueCreate(ACCOUNT, "allergy", { iv: "iv-1", ciphertext: "ct-1" });
    await queueUpdate(ACCOUNT, created.id, "allergy", { iv: "iv-2", ciphertext: "ct-2" });

    expect(await pendingCount(ACCOUNT)).toBe(1);

    vi.mocked(createRecord).mockResolvedValue(row("srv-1", { ciphertext: "ct-2" }));
    const result = await syncOutbox(session());

    expect(createRecord).toHaveBeenCalledTimes(1);
    expect(vi.mocked(createRecord).mock.calls[0][2]).toEqual({ iv: "iv-2", ciphertext: "ct-2" });
    expect(updateRecord).not.toHaveBeenCalled();
    expect(result).toEqual({ synced: 1, pending: 0, conflict: false });
    expect((await readCachedRecords(ACCOUNT)).map((item) => item.id)).toEqual(["srv-1"]);
  });

  it("drops a local create that is deleted before syncing", async () => {
    const created = await queueCreate(ACCOUNT, "allergy", { iv: "iv-1", ciphertext: "ct-1" });
    await queueDelete(ACCOUNT, created.id);

    expect(await pendingCount(ACCOUNT)).toBe(0);
    expect(await readCachedRecords(ACCOUNT)).toEqual([]);

    const result = await syncOutbox(session());
    expect(createRecord).not.toHaveBeenCalled();
    expect(deleteRecord).not.toHaveBeenCalled();
    expect(result).toEqual({ synced: 0, pending: 0, conflict: false });
  });

  it("queues a delete as a tombstone and removes it after syncing", async () => {
    await replaceServerRecords(ACCOUNT, [row("srv-1")]);
    await queueDelete(ACCOUNT, "srv-1");

    const cached = await readCachedRecords(ACCOUNT);
    expect(cached).toHaveLength(1);
    expect(cached[0].pending).toBe("delete");
    expect(await pendingCount(ACCOUNT)).toBe(1);

    vi.mocked(deleteRecord).mockResolvedValue(undefined);
    const result = await syncOutbox(session());

    expect(deleteRecord).toHaveBeenCalledWith(expect.anything(), "srv-1", 1);
    expect(result).toEqual({ synced: 1, pending: 0, conflict: false });
    expect(await readCachedRecords(ACCOUNT)).toEqual([]);
  });

  it("treats a missing update target as a create", async () => {
    await replaceServerRecords(ACCOUNT, [row("srv-1")]);
    await queueUpdate(ACCOUNT, "srv-1", "allergy", { iv: "iv-2", ciphertext: "ct-2" });

    vi.mocked(updateRecord).mockRejectedValue(new ApiError(404, "gone"));
    vi.mocked(createRecord).mockResolvedValue(row("srv-2", { ciphertext: "ct-2" }));

    const result = await syncOutbox(session());

    expect(result).toEqual({ synced: 1, pending: 0, conflict: false });
    const cached = await readCachedRecords(ACCOUNT);
    expect(cached.map((item) => item.id)).toEqual(["srv-2"]);
    expect(cached[0].ciphertext).toBe("ct-2");
  });

  it("sends the cached version when updating", async () => {
    await replaceServerRecords(ACCOUNT, [row("srv-1", { version: 3 })]);
    await queueUpdate(ACCOUNT, "srv-1", "allergy", { iv: "iv-2", ciphertext: "ct-2" });

    vi.mocked(updateRecord).mockResolvedValue(
      row("srv-1", { ciphertext: "ct-2", version: 4 })
    );

    const result = await syncOutbox(session());

    expect(updateRecord).toHaveBeenCalledWith(
      expect.anything(),
      "srv-1",
      "allergy",
      { iv: "iv-2", ciphertext: "ct-2" },
      3
    );
    expect(result).toEqual({ synced: 1, pending: 0, conflict: false });
    expect((await readCachedRecords(ACCOUNT))[0].version).toBe(4);
  });

  it("reports a version conflict without dropping the local edit", async () => {
    await replaceServerRecords(ACCOUNT, [row("srv-1", { version: 1 })]);
    await queueUpdate(ACCOUNT, "srv-1", "allergy", { iv: "iv-2", ciphertext: "ct-2" });

    vi.mocked(updateRecord).mockRejectedValue(new ApiError(409, "conflict", "conflict"));

    const result = await syncOutbox(session());

    expect(result).toEqual({ synced: 0, pending: 1, conflict: true });
    const cached = await readCachedRecords(ACCOUNT);
    expect(cached[0].pending).toBe("update");
    expect(cached[0].ciphertext).toBe("ct-2");
  });

  it("can force pending edits onto the latest server version", async () => {
    await replaceServerRecords(ACCOUNT, [row("srv-1", { version: 1 })]);
    await queueUpdate(ACCOUNT, "srv-1", "allergy", { iv: "iv-2", ciphertext: "ct-2" });

    vi.mocked(updateRecord)
      .mockRejectedValueOnce(new ApiError(409, "conflict", "conflict"))
      .mockResolvedValue(row("srv-1", { ciphertext: "ct-2", version: 2 }));
    vi.mocked(listRecords).mockResolvedValue([row("srv-1", { version: 2 })]);

    await syncOutbox(session());
    const result = await forcePendingUpdates(session());

    expect(updateRecord).toHaveBeenLastCalledWith(
      expect.anything(),
      "srv-1",
      "allergy",
      { iv: "iv-2", ciphertext: "ct-2" },
      2
    );
    expect(result).toEqual({ synced: 1, pending: 0, conflict: false });
  });

  it("sends the cached version when deleting", async () => {
    await replaceServerRecords(ACCOUNT, [row("srv-1", { version: 4 })]);
    await queueDelete(ACCOUNT, "srv-1");
    vi.mocked(deleteRecord).mockResolvedValue(undefined);

    await syncOutbox(session());

    expect(deleteRecord).toHaveBeenCalledWith(expect.anything(), "srv-1", 4);
  });

  it("keeps operations when the network is unavailable", async () => {
    await queueCreate(ACCOUNT, "allergy", { iv: "iv-1", ciphertext: "ct-1" });
    vi.mocked(createRecord).mockRejectedValue(new TypeError("fetch failed"));

    const failed = await syncOutbox(session());
    expect(failed).toEqual({ synced: 0, pending: 1, conflict: false });

    vi.mocked(createRecord).mockResolvedValue(row("srv-1"));
    const retried = await syncOutbox(session());
    expect(retried).toEqual({ synced: 1, pending: 0, conflict: false });
  });

  it("does not contact the API without a token", async () => {
    await queueCreate(ACCOUNT, "allergy", { iv: "iv-1", ciphertext: "ct-1" });

    const result = await syncOutbox(session(null));
    expect(result).toEqual({ synced: 0, pending: 1, conflict: false });
    expect(createRecord).not.toHaveBeenCalled();
  });

  it("drops a delete whose record is already gone", async () => {
    await replaceServerRecords(ACCOUNT, [row("srv-1")]);
    await queueDelete(ACCOUNT, "srv-1");
    vi.mocked(deleteRecord).mockRejectedValue(new ApiError(404, "gone"));

    const result = await syncOutbox(session());

    expect(result).toEqual({ synced: 1, pending: 0, conflict: false });
    expect(await readCachedRecords(ACCOUNT)).toEqual([]);
  });

  it("applies a newer edit made while a create is in flight", async () => {
    const created = await queueCreate(ACCOUNT, "allergy", { iv: "iv-1", ciphertext: "ct-1" });
    vi.mocked(createRecord).mockImplementation(async () => {
      await queueUpdate(ACCOUNT, created.id, "allergy", { iv: "iv-3", ciphertext: "ct-3" });
      return row("srv-1", { ciphertext: "ct-1", version: 1 });
    });
    vi.mocked(updateRecord).mockResolvedValue(row("srv-1", { ciphertext: "ct-3", version: 2 }));

    const result = await syncOutbox(session());

    expect(updateRecord).toHaveBeenCalledWith(
      expect.anything(),
      "srv-1",
      "allergy",
      { iv: "iv-3", ciphertext: "ct-3" },
      1
    );
    expect(result).toEqual({ synced: 1, pending: 0, conflict: false });
    expect((await readCachedRecords(ACCOUNT))[0].ciphertext).toBe("ct-3");
  });

  it("keeps a newer edit made while an update is in flight", async () => {
    await replaceServerRecords(ACCOUNT, [row("srv-1")]);
    await queueUpdate(ACCOUNT, "srv-1", "allergy", { iv: "iv-2", ciphertext: "ct-2" });
    vi.mocked(updateRecord).mockImplementation(async () => {
      await queueUpdate(ACCOUNT, "srv-1", "allergy", { iv: "iv-3", ciphertext: "ct-3" });
      return row("srv-1", { ciphertext: "ct-2", version: 2 });
    });

    const result = await syncOutbox(session());

    expect(result).toEqual({ synced: 1, pending: 1, conflict: false });
    const cached = await readCachedRecords(ACCOUNT);
    expect(cached[0].ciphertext).toBe("ct-3");
    expect(cached[0].pending).toBe("update");
  });

  it("preserves a delete queued while an update is in flight", async () => {
    await replaceServerRecords(ACCOUNT, [row("srv-1")]);
    await queueUpdate(ACCOUNT, "srv-1", "allergy", { iv: "iv-2", ciphertext: "ct-2" });
    vi.mocked(updateRecord).mockImplementation(async () => {
      await queueDelete(ACCOUNT, "srv-1");
      return row("srv-1", { ciphertext: "ct-2", version: 2 });
    });

    const result = await syncOutbox(session());

    expect(result).toEqual({ synced: 1, pending: 1, conflict: false });
    expect((await readCachedRecords(ACCOUNT))[0].pending).toBe("delete");
  });

  it("ignores updates for unknown or deleting local records", async () => {
    expect(await queueUpdate(ACCOUNT, "missing", "allergy", { iv: "iv", ciphertext: "ct" })).toBeNull();

    await replaceServerRecords(ACCOUNT, [row("srv-1")]);
    await queueDelete(ACCOUNT, "srv-1");
    expect(await queueUpdate(ACCOUNT, "srv-1", "allergy", { iv: "iv", ciphertext: "ct" })).toBeNull();
  });

  it("ignores deletes for unknown local records", async () => {
    await queueDelete(ACCOUNT, "missing");
    expect(await pendingCount(ACCOUNT)).toBe(0);
  });

  it("coalesces repeated edits into a single update", async () => {
    await replaceServerRecords(ACCOUNT, [row("srv-1")]);
    await queueUpdate(ACCOUNT, "srv-1", "allergy", { iv: "iv-2", ciphertext: "ct-2" });
    await queueUpdate(ACCOUNT, "srv-1", "allergy", { iv: "iv-3", ciphertext: "ct-3" });
    vi.mocked(updateRecord).mockResolvedValue(row("srv-1", { ciphertext: "ct-3", version: 2 }));

    await syncOutbox(session());

    expect(updateRecord).toHaveBeenCalledTimes(1);
    expect(vi.mocked(updateRecord).mock.calls[0][3]).toEqual({
      iv: "iv-3",
      ciphertext: "ct-3"
    });
  });
});

describe("forcePendingUpdates", () => {
  it("refuses to run without a token", async () => {
    await expect(forcePendingUpdates(session(null))).rejects.toMatchObject({ status: 0 });
  });

  it("skips create operations", async () => {
    await queueCreate(ACCOUNT, "allergy", { iv: "iv", ciphertext: "ct" });
    vi.mocked(listRecords).mockResolvedValue([]);
    vi.mocked(createRecord).mockResolvedValue(row("srv-1"));

    const result = await forcePendingUpdates(session());

    expect(result).toEqual({ synced: 1, pending: 0, conflict: false });
  });

  it("leaves updates alone when the record is missing from the server", async () => {
    await replaceServerRecords(ACCOUNT, [row("srv-1")]);
    await queueUpdate(ACCOUNT, "srv-1", "allergy", { iv: "iv-2", ciphertext: "ct-2" });
    vi.mocked(listRecords).mockResolvedValue([]);
    vi.mocked(updateRecord).mockRejectedValue(new ApiError(409, "conflict", "conflict"));

    const result = await forcePendingUpdates(session());

    expect(result).toEqual({ synced: 0, pending: 1, conflict: true });
    expect(updateRecord).toHaveBeenCalledWith(
      expect.anything(),
      "srv-1",
      "allergy",
      { iv: "iv-2", ciphertext: "ct-2" },
      1
    );
  });
});
