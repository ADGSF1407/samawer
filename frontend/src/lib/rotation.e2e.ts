import { beforeAll, describe, expect, it } from "vitest";

import { createRecord, listRecords } from "./api";
import { decryptJson, encryptJson } from "./crypto";
import { login, recoverAccount, register, rotateRecords } from "./session";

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

async function decodeAll(session: Awaited<ReturnType<typeof login>>) {
  const rows = await listRecords(session);
  return Promise.all(rows.map((row) => decryptJson<unknown>(session.dek, row)));
}

suite("record-key rotation against a live API", () => {
  it("re-encrypts records, invalidates sessions and keeps recovery working", async () => {
    const phone = `+2215${String(Date.now()).slice(-8)}`;
    const allergy = { name: "Arachide", severity: "high" };
    const medication = { name: "Paracétamol", dose: "500 mg" };

    const created = await register(phone, "123456");
    await createRecord(created.session, "allergy", await encryptJson(created.session.dek, allergy));
    await createRecord(
      created.session,
      "medication",
      await encryptJson(created.session.dek, medication)
    );

    const rotated = await rotateRecords(created.session);
    expect(rotated.token).not.toBe(created.session.token);
    expect(rotated.account.recordKey).not.toBeNull();

    const decoded = await decodeAll(rotated);
    expect(decoded).toEqual(expect.arrayContaining([allergy, medication]));

    const rows = await listRecords(rotated);
    await expect(decryptJson(created.session.dek, rows[0])).rejects.toThrow();
    await expect(listRecords(created.session)).rejects.toThrow();

    const relogged = await login(phone, "123456");
    expect(relogged.account.recordKey).not.toBeNull();
    expect(await decodeAll(relogged)).toEqual(expect.arrayContaining([allergy, medication]));

    const recovered = await recoverAccount(phone, created.recoveryCode, "999999");
    expect(await decodeAll(recovered.session)).toEqual(
      expect.arrayContaining([allergy, medication])
    );
  });
});
