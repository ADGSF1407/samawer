import { beforeAll, describe, expect, it } from "vitest";

import { createRecord, listRecords } from "./api";
import { decryptJson, encryptJson } from "./crypto";
import { changePin, login, register } from "./session";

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

suite("PIN rotation against a live API", () => {
  it("rotates the PIN, invalidates old sessions and keeps the data key", async () => {
    const phone = `+2217${String(Date.now()).slice(-8)}`;
    const profile = { name: "Awa Diop", bloodType: "O+" };

    const created = await register(phone, "123456");
    await createRecord(
      created.session,
      "profile",
      await encryptJson(created.session.dek, profile)
    );

    const rotated = await changePin(created.session, "123456", "654321");
    expect(rotated.token).not.toBe(created.session.token);

    const rows = await listRecords(rotated);
    expect(await decryptJson(rotated.dek, rows[0])).toEqual(profile);

    await expect(listRecords(created.session)).rejects.toThrow();
    await expect(login(phone, "123456")).rejects.toThrow();

    const relogged = await login(phone, "654321");
    const afterLogin = await listRecords(relogged);
    expect(await decryptJson(relogged.dek, afterLogin[0])).toEqual(profile);
  });

  it("rejects a wrong current PIN without rotating", async () => {
    const phone = `+2217${String(Date.now()).slice(-8)}`;
    const created = await register(phone, "123456");

    await expect(changePin(created.session, "000000", "654321")).rejects.toThrow(
      "Code PIN actuel incorrect."
    );
    expect((await listRecords(created.session)).length).toBe(0);
  });
});
