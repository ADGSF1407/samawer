import { describe, expect, it } from "vitest";

import {
  decryptJson,
  deriveAuthKey,
  deriveKek,
  encryptJson,
  exportKey,
  fromBase64,
  generateDek,
  generateRecoveryCode,
  importKey,
  newSalt,
  normalizeRecoveryCode,
  randomBytes,
  recoveryVerifier,
  toBase64,
  unwrapDek,
  wrapDek
} from "./crypto";

describe("base64 helpers", () => {
  it("round-trips arbitrary bytes", () => {
    const bytes = randomBytes(64);
    expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes));
  });

  it("produces fresh salts", () => {
    expect(newSalt()).not.toBe(newSalt());
  });
});

describe("deriveAuthKey", () => {
  it("is deterministic for the same pin and salt", async () => {
    const salt = newSalt();
    const first = await deriveAuthKey("123456", salt);
    const second = await deriveAuthKey("123456", salt);
    expect(first).toBe(second);
  });

  it("changes with the salt", async () => {
    const first = await deriveAuthKey("123456", newSalt());
    const second = await deriveAuthKey("123456", newSalt());
    expect(first).not.toBe(second);
  });
});

describe("record encryption", () => {
  it("round-trips JSON with the data key", async () => {
    const dek = await generateDek();
    const encrypted = await encryptJson(dek, { name: "Awa", allergies: ["pollen"] });
    const plain = await decryptJson<{ name: string; allergies: string[] }>(dek, encrypted);
    expect(plain).toEqual({ name: "Awa", allergies: ["pollen"] });
  });

  it("rejects a different key", async () => {
    const encrypted = await encryptJson(await generateDek(), { secret: true });
    await expect(decryptJson(await generateDek(), encrypted)).rejects.toBeTruthy();
  });
});

describe("data key wrapping", () => {
  it("unwraps the data key with the PIN-derived key", async () => {
    const salt = newSalt();
    const dek = await generateDek();
    const kek = await deriveKek("654321", salt);
    const wrapped = await wrapDek(dek, kek);

    const restored = await unwrapDek(wrapped, await deriveKek("654321", salt));
    const payload = { value: 42 };
    expect(await decryptJson(restored, await encryptJson(dek, payload))).toEqual(payload);
    expect(await decryptJson(restored, await encryptJson(restored, payload))).toEqual(payload);
  });

  it("fails to unwrap with the wrong PIN", async () => {
    const salt = newSalt();
    const wrapped = await wrapDek(await generateDek(), await deriveKek("654321", salt));
    await expect(unwrapDek(wrapped, await deriveKek("000000", salt))).rejects.toBeTruthy();
  });

  it("imports an exported share key", async () => {
    const key = await generateDek();
    const encrypted = await encryptJson(key, ["shared"]);
    const restored = await importKey(await exportKey(key));
    expect(await decryptJson(restored, encrypted)).toEqual(["shared"]);
  });

  it("can re-wrap an extractable recovered key", async () => {
    const salt = newSalt();
    const dek = await generateDek();
    const wrapped = await wrapDek(dek, await deriveKek("654321", salt));

    const recovered = await unwrapDek(wrapped, await deriveKek("654321", salt), true);
    const nextSalt = newSalt();
    const rewrapped = await wrapDek(recovered, await deriveKek("111111", nextSalt));
    const sessionKey = await unwrapDek(rewrapped, await deriveKek("111111", nextSalt));

    const payload = { value: "recovered" };
    expect(await decryptJson(sessionKey, await encryptJson(dek, payload))).toEqual(payload);
  });
});

describe("recovery code", () => {
  it("uses grouped uppercase characters without ambiguous letters", () => {
    const code = generateRecoveryCode();
    expect(code).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){4}$/);
    expect(code).not.toMatch(/[IO01]/);
  });

  it("normalizes user input", () => {
    expect(normalizeRecoveryCode(" abcd-efgh 2345 ")).toBe("ABCDEFGH2345");
  });

  it("derives a stable verifier regardless of formatting", async () => {
    const verifier = await recoveryVerifier("ABCD-EFGH-JKMN-PQRS-TUVW");
    expect(verifier).toMatch(/^[0-9a-f]{64}$/);
    expect(await recoveryVerifier("abcd efgh jkmn pqrs tuvw")).toBe(verifier);
    expect(await recoveryVerifier("ABCD-EFGH-JKMN-PQRS-TUVX")).not.toBe(verifier);
  });
});
