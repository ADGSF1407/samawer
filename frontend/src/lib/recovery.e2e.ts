import { beforeAll, describe, expect, it } from "vitest";

import { decryptJson, encryptJson } from "./crypto";
import { createRecord, listRecords } from "./api";
import { login, recoverAccount, register } from "./session";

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

suite("recovery against a live API", () => {
  it("restores the data key and invalidates the old session", async () => {
    const phone = `+2217${String(Date.now()).slice(-8)}`;
    const profile = { name: "Awa Diop", bloodType: "O+" };

    const created = await register(phone, "123456");
    const record = await createRecord(
      created.session,
      "profile",
      await encryptJson(created.session.dek, profile)
    );
    expect(record.type).toBe("profile");

    const recovered = await recoverAccount(phone, created.recoveryCode, "654321");
    const records = await listRecords(recovered.session);
    const decrypted = await decryptJson<typeof profile>(recovered.session.dek, records[0]);
    expect(decrypted).toEqual(profile);

    await expect(listRecords(created.session)).rejects.toThrow();

    const relogged = await login(phone, "654321");
    const afterLogin = await listRecords(relogged);
    expect(await decryptJson(relogged.dek, afterLogin[0])).toEqual(profile);
  });
});
