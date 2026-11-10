import "fake-indexeddb/auto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { listRecords } from "./api";
import { decryptJson, encryptJson } from "./crypto";
import {
  pendingCount,
  queueCreate,
  readCachedRecords,
  resetOfflineDb,
  syncOutbox
} from "./offline";
import { login, register } from "./session";

declare const __SAMAWER_API__: string;

const base = __SAMAWER_API__.replace(/\/$/, "");
const suite = base ? describe : describe.skip;

const store = new Map<string, string>();

beforeAll(() => {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, String(value)),
      removeItem: (key: string) => store.delete(key)
    }
  });

  const realFetch = globalThis.fetch;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === "string" && input.startsWith("/") ? `${base}${input}` : input;
    return realFetch(target as RequestInfo, init);
  }) as typeof fetch;
});

afterAll(async () => {
  await resetOfflineDb();
});

suite("offline queue against a live API", () => {
  it("keeps an offline write and syncs it after reconnecting", async () => {
    await resetOfflineDb();

    const phone = `+2216${String(Date.now()).slice(-8)}`;
    const data = { name: "Arachide", severity: "high", reaction: "Urticaire", notes: "" };

    const { session } = await register(phone, "123456");
    await queueCreate(phone, "allergy", await encryptJson(session.dek, data));

    expect(await pendingCount(phone)).toBe(1);
    expect((await readCachedRecords(phone))[0].pending).toBe("create");

    const skipped = await syncOutbox({ ...session, token: null });
    expect(skipped).toEqual({ synced: 0, pending: 1, conflict: false });

    const online = await login(phone, "123456");
    const result = await syncOutbox(online);
    expect(result).toEqual({ synced: 1, pending: 0, conflict: false });

    const rows = await listRecords(online);
    expect(rows).toHaveLength(1);
    expect(await decryptJson(online.dek, rows[0])).toEqual(data);
    expect((await readCachedRecords(phone))[0].pending).toBeNull();
  });
});
