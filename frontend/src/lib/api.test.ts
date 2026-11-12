import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  createRecord,
  createShare,
  deleteAccount,
  deleteRecord,
  fetchPublicShare,
  isNetworkError,
  listAudit,
  listRecords,
  listShares,
  revokeShare,
  updateRecord
} from "./api";
import type { Session } from "./session";

const session: Session = {
  token: "token-1",
  vaultKey: {} as CryptoKey,
  dek: {} as CryptoKey,
  account: {
    phone: "+221770000000",
    authSalt: "auth-salt",
    kdfSalt: "kdf-salt",
    wrappedDek: "wrapped",
    recordKey: null
  }
};

function jsonResponse(body: unknown, status = 200): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body
  } as Response;
}

function stubFetch(impl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  const spy = vi.fn(impl);
  vi.stubGlobal("fetch", spy);
  return spy;
}

function headersOf(call: [RequestInfo | URL, RequestInit?]): Headers {
  return new Headers(call[1]?.headers);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("request", () => {
  it("returns the data envelope and sends the bearer token", async () => {
    const spy = stubFetch(async () => jsonResponse({ data: [{ id: "r1" }] }));

    await expect(listRecords(session)).resolves.toEqual([{ id: "r1" }]);

    const [path, init] = spy.mock.calls[0] as [RequestInfo | URL, RequestInit?];
    expect(path).toBe("/api/records");
    expect(headersOf([path, init]).get("Authorization")).toBe("Bearer token-1");
  });

  it("refuses to call the API without a token", async () => {
    const spy = stubFetch(async () => jsonResponse({ data: [] }));

    await expect(listRecords({ ...session, token: null })).rejects.toMatchObject({
      status: 0,
      message: "Session hors-ligne."
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it("sends JSON bodies with a content type", async () => {
    const spy = stubFetch(async () => jsonResponse({ data: { id: "r1" } }, 201));

    await createRecord(session, "allergy", { iv: "iv-1", ciphertext: "ct-1" });

    const [path, init] = spy.mock.calls[0] as [RequestInfo | URL, RequestInit?];
    expect(path).toBe("/api/records");
    expect(init?.method).toBe("POST");
    expect(headersOf([path, init]).get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init?.body))).toEqual({
      type: "allergy",
      iv: "iv-1",
      ciphertext: "ct-1"
    });
  });

  it("turns error envelopes into ApiError", async () => {
    stubFetch(async () => jsonResponse({ error: { code: "bad_key", message: "Refusé." } }, 401));

    const error = await listRecords(session).catch((caught) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: "bad_key", message: "Refusé." });
  });

  it("falls back to a generic message when the body is not JSON", async () => {
    stubFetch(async () => ({
      status: 500,
      ok: false,
      json: async () => {
        throw new Error("not json");
      }
    } as unknown as Response));

    await expect(listRecords(session)).rejects.toMatchObject({
      status: 500,
      code: "",
      message: "Erreur réseau."
    });
  });

  it("returns undefined for 204 responses", async () => {
    stubFetch(async () => jsonResponse(undefined, 204));

    await expect(revokeShare(session, "share-1")).resolves.toBeUndefined();
  });

  it("propagates network failures and detects them", async () => {
    stubFetch(async () => {
      throw new TypeError("Failed to fetch");
    });

    const error = await listRecords(session).catch((caught) => caught);

    expect(isNetworkError(error)).toBe(true);
    expect(isNetworkError(new Error("boom"))).toBe(false);
  });
});

describe("endpoint helpers", () => {
  it("builds record update and delete requests", async () => {
    const spy = stubFetch(async () => jsonResponse({ data: { id: "r1" } }));

    await updateRecord(session, "r1", "medication", { iv: "iv", ciphertext: "ct" }, 3);
    await deleteRecord(session, "r1");
    await deleteRecord(session, "r1", 4);

    const calls = spy.mock.calls as [string, RequestInit?][];
    expect(calls[0][0]).toBe("/api/records/r1");
    expect(calls[0][1]?.method).toBe("PUT");
    expect(JSON.parse(String(calls[0][1]?.body))).toMatchObject({ version: 3 });
    expect(calls[1][0]).toBe("/api/records/r1");
    expect(calls[2][0]).toBe("/api/records/r1?version=4");
  });

  it("builds share and audit requests", async () => {
    const spy = stubFetch(async () => jsonResponse({ data: [] }));

    await createShare(session, { iv: "iv", ciphertext: "ct" }, "Médecin", 3600);
    await listShares(session);
    await listAudit(session);
    await fetchPublicShare("token with spaces");

    const calls = spy.mock.calls as [string, RequestInit?][];
    expect(JSON.parse(String(calls[0][1]?.body))).toEqual({
      iv: "iv",
      ciphertext: "ct",
      label: "Médecin",
      expires_in: 3600
    });
    expect(calls[1][0]).toBe("/api/shares");
    expect(calls[2][0]).toBe("/api/audit");
    expect(calls[3][0]).toBe("/api/public/shares/token%20with%20spaces");
    expect(headersOf([calls[3][0], calls[3][1]]).get("Authorization")).toBeNull();
  });

  it("sends the account deletion request with the bearer token", async () => {
    const spy = stubFetch(async () => jsonResponse({ data: { deleted: true } }));

    await expect(deleteAccount(session)).resolves.toEqual({ deleted: true });

    const [path, init] = spy.mock.calls[0] as [RequestInfo | URL, RequestInit?];
    expect(path).toBe("/api/auth/account");
    expect(init?.method).toBe("DELETE");
    expect(headersOf([path, init]).get("Authorization")).toBe("Bearer token-1");
  });
});
