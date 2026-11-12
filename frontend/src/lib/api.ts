import type { Session } from "./session";

export interface ApiRecord {
  id: string;
  type: string;
  ciphertext: string;
  iv: string;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface ApiShare {
  id: string;
  label: string;
  expires_at: string;
  revoked: number;
  created_at: string;
}

export interface CreatedShare {
  id: string;
  token: string;
  label: string;
  expires_at: string;
}

export interface PublicShare {
  ciphertext: string;
  iv: string;
  label: string;
  expires_at: string;
}

export interface AuditEvent {
  id: number;
  event: string;
  created_at: string;
  label: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code = ""
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function isNetworkError(error: unknown): boolean {
  return error instanceof TypeError;
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  session?: Session
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("Content-Type", "application/json");
  if (session) {
    if (!session.token) throw new ApiError(0, "Session hors-ligne.");
    headers.set("Authorization", `Bearer ${session.token}`);
  }

  const response = await fetch(path, { ...init, headers });
  if (response.status === 204) return undefined as T;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      response.status,
      payload?.error?.message ?? "Erreur réseau.",
      payload?.error?.code ?? ""
    );
  }
  return payload.data as T;
}

export function listRecords(session: Session): Promise<ApiRecord[]> {
  return request<ApiRecord[]>("/api/records", {}, session);
}

export function createRecord(
  session: Session,
  type: string,
  encrypted: { iv: string; ciphertext: string }
): Promise<ApiRecord> {
  return request<ApiRecord>(
    "/api/records",
    { method: "POST", body: JSON.stringify({ type, ...encrypted }) },
    session
  );
}

export function updateRecord(
  session: Session,
  id: string,
  type: string,
  encrypted: { iv: string; ciphertext: string },
  version: number
): Promise<ApiRecord> {
  return request<ApiRecord>(
    `/api/records/${id}`,
    { method: "PUT", body: JSON.stringify({ type, ...encrypted, version }) },
    session
  );
}

export function deleteRecord(
  session: Session,
  id: string,
  version?: number
): Promise<void> {
  const query = version === undefined ? "" : `?version=${version}`;
  return request<void>(`/api/records/${id}${query}`, { method: "DELETE" }, session);
}

export function createShare(
  session: Session,
  encrypted: { iv: string; ciphertext: string },
  label: string,
  expiresIn: number
): Promise<CreatedShare> {
  return request<CreatedShare>(
    "/api/shares",
    {
      method: "POST",
      body: JSON.stringify({ ...encrypted, label, expires_in: expiresIn })
    },
    session
  );
}

export function listShares(session: Session): Promise<ApiShare[]> {
  return request<ApiShare[]>("/api/shares", {}, session);
}

export function revokeShare(session: Session, id: string): Promise<void> {
  return request<void>(`/api/shares/${id}`, { method: "DELETE" }, session);
}

export function fetchPublicShare(token: string): Promise<PublicShare> {
  return request<PublicShare>(`/api/public/shares/${encodeURIComponent(token)}`);
}

export function listAudit(session: Session): Promise<AuditEvent[]> {
  return request<AuditEvent[]>("/api/audit", {}, session);
}

export function deleteAccount(session: Session): Promise<void> {
  return request<void>("/api/auth/account", { method: "DELETE" }, session);
}
