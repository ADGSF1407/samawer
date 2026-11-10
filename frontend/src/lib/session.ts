import { listRecords } from "./api";
import {
  decryptJson,
  deriveAuthKey,
  deriveKek,
  deriveRecoveryKek,
  encryptJson,
  exportKey,
  generateDek,
  generateRecoveryCode,
  importKey,
  newSalt,
  recoveryVerifier,
  unwrapDek,
  wrapDek
} from "./crypto";

export interface AccountMeta {
  phone: string;
  authSalt: string;
  kdfSalt: string;
  wrappedDek: string;
  recordKey: string | null;
}

const ACCOUNT_KEY = "samawer.account";

export interface Session {
  token: string | null;
  vaultKey: CryptoKey;
  dek: CryptoKey;
  account: AccountMeta;
}

export class OfflineError extends Error {
  constructor() {
    super("Hors-ligne.");
    this.name = "OfflineError";
  }
}

interface AuthResponse {
  token: string;
  account_id: string;
  wrapped_dek?: string;
  record_key?: string | null;
  kdf_salt?: string;
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(path, init);
  } catch {
    throw new OfflineError();
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await send(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  return parse<T>(response);
}

async function postAuthed<T>(path: string, body: unknown, token: string): Promise<T> {
  const response = await send(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body)
  });
  return parse<T>(response);
}

async function get<T>(path: string): Promise<T> {
  const response = await send(path);
  return parse<T>(response);
}

async function parse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload?.error?.message ?? "Erreur réseau.";
    throw new Error(message);
  }
  return payload.data as T;
}

function saveAccount(meta: AccountMeta): void {
  localStorage.setItem(ACCOUNT_KEY, JSON.stringify(meta));
}

export function loadAccount(): AccountMeta | null {
  const raw = localStorage.getItem(ACCOUNT_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AccountMeta;
  } catch {
    return null;
  }
}

export function forgetAccount(): void {
  localStorage.removeItem(ACCOUNT_KEY);
}

export async function register(phone: string, pin: string): Promise<{ session: Session; recoveryCode: string }> {
  const authSalt = newSalt();
  const kdfSalt = newSalt();
  const authKey = await deriveAuthKey(pin, authSalt);
  const kek = await deriveKek(pin, kdfSalt);
  const vaultKey = await generateDek();
  const dek = await generateDek();
  const wrappedDek = await wrapDek(vaultKey, kek);
  const recordKey = await wrapDek(dek, vaultKey);

  const recoveryCode = generateRecoveryCode();
  const recoveryKek = await deriveRecoveryKek(recoveryCode, kdfSalt);
  const recoveryWrappedDek = await wrapDek(vaultKey, recoveryKek);
  const recoveryHash = await recoveryVerifier(recoveryCode);

  const auth = await post<AuthResponse>("/api/auth/register", {
    phone,
    auth_salt: authSalt,
    auth_key: authKey,
    kdf_salt: kdfSalt,
    wrapped_dek: wrappedDek,
    record_key: recordKey,
    recovery_wrapped_dek: recoveryWrappedDek,
    recovery_hash: recoveryHash
  });

  const account: AccountMeta = { phone, authSalt, kdfSalt, wrappedDek, recordKey };
  saveAccount(account);
  return {
    session: {
      token: auth.token,
      vaultKey: await importKey(await exportKey(vaultKey)),
      dek: await importKey(await exportKey(dek)),
      account
    },
    recoveryCode
  };
}

export async function login(phone: string, pin: string): Promise<Session> {
  const salts = await get<{ auth_salt: string; kdf_salt: string }>(
    `/api/auth/salts?phone=${encodeURIComponent(phone)}`
  );
  const authKey = await deriveAuthKey(pin, salts.auth_salt);
  const auth = await post<AuthResponse>("/api/auth/login", { phone, auth_key: authKey });
  const kek = await deriveKek(pin, salts.kdf_salt);
  const vaultKey = await unwrapDek(auth.wrapped_dek ?? "", kek);
  const dek = auth.record_key ? await unwrapDek(auth.record_key, vaultKey) : vaultKey;
  const account: AccountMeta = {
    phone,
    authSalt: salts.auth_salt,
    kdfSalt: salts.kdf_salt,
    wrappedDek: auth.wrapped_dek ?? "",
    recordKey: auth.record_key ?? null
  };
  saveAccount(account);
  return { token: auth.token, vaultKey, dek, account };
}

export async function unlock(pin: string, meta: AccountMeta): Promise<Session> {
  const kek = await deriveKek(pin, meta.kdfSalt);
  let vaultKey: CryptoKey;
  let dek: CryptoKey;
  try {
    vaultKey = await unwrapDek(meta.wrappedDek, kek);
    dek = meta.recordKey ? await unwrapDek(meta.recordKey, vaultKey) : vaultKey;
  } catch {
    throw new Error("Code PIN incorrect.");
  }

  const authKey = await deriveAuthKey(pin, meta.authSalt);
  try {
    const auth = await post<AuthResponse>("/api/auth/login", {
      phone: meta.phone,
      auth_key: authKey
    });
    return { token: auth.token, vaultKey, dek, account: meta };
  } catch (error) {
    if (error instanceof OfflineError) {
      return { token: null, vaultKey, dek, account: meta };
    }
    throw error;
  }
}

export async function changePin(
  current: Session,
  oldPin: string,
  newPin: string
): Promise<Session> {
  if (!current.token) throw new OfflineError();

  let vaultKey: CryptoKey;
  try {
    const oldKek = await deriveKek(oldPin, current.account.kdfSalt);
    vaultKey = await unwrapDek(current.account.wrappedDek, oldKek, true);
  } catch {
    throw new Error("Code PIN actuel incorrect.");
  }

  const authSalt = newSalt();
  const authKey = await deriveAuthKey(newPin, authSalt);
  const kek = await deriveKek(newPin, current.account.kdfSalt);
  const wrappedDek = await wrapDek(vaultKey, kek);

  const auth = await postAuthed<AuthResponse>(
    "/api/auth/pin",
    { auth_salt: authSalt, auth_key: authKey, wrapped_dek: wrappedDek },
    current.token
  );

  const account: AccountMeta = { ...current.account, authSalt, wrappedDek };
  saveAccount(account);
  return {
    token: auth.token,
    vaultKey: await importKey(await exportKey(vaultKey)),
    dek: current.dek,
    account
  };
}

const ROTATION_CHUNK = 100;

export async function rotateRecords(current: Session): Promise<Session> {
  if (!current.token) throw new OfflineError();

  const rows = await listRecords(current);
  const nextDek = await generateDek();
  const recordKey = await wrapDek(nextDek, current.vaultKey);
  const prepared = await postAuthed<{ rotation_id: string }>(
    "/api/auth/rotate/prepare",
    { record_key: recordKey },
    current.token
  );

  for (let index = 0; index < rows.length; index += ROTATION_CHUNK) {
    const records = [];
    for (const row of rows.slice(index, index + ROTATION_CHUNK)) {
      const data = await decryptJson<unknown>(current.dek, row);
      const encrypted = await encryptJson(nextDek, data);
      records.push({ id: row.id, ciphertext: encrypted.ciphertext, iv: encrypted.iv });
    }
    await postAuthed(
      "/api/auth/rotate/chunk",
      { rotation_id: prepared.rotation_id, records },
      current.token
    );
  }

  const auth = await postAuthed<AuthResponse>(
    "/api/auth/rotate/finalize",
    { rotation_id: prepared.rotation_id },
    current.token
  );

  const account: AccountMeta = { ...current.account, recordKey };
  saveAccount(account);
  return {
    token: auth.token,
    vaultKey: current.vaultKey,
    dek: await importKey(await exportKey(nextDek)),
    account
  };
}

export async function recoverAccount(
  phone: string,
  code: string,
  newPin: string
): Promise<{ session: Session; recoveryCode: string }> {
  const verifier = await recoveryVerifier(code);
  const prepared = await post<{
    kdf_salt: string;
    recovery_wrapped_dek: string;
    record_key?: string | null;
  }>("/api/auth/recover/prepare", { phone, recovery_hash: verifier });

  const oldKek = await deriveRecoveryKek(code, prepared.kdf_salt);
  const vaultKey = await unwrapDek(prepared.recovery_wrapped_dek, oldKek, true);
  const dek = prepared.record_key
    ? await unwrapDek(prepared.record_key, vaultKey, true)
    : vaultKey;

  const authSalt = newSalt();
  const kdfSalt = newSalt();
  const authKey = await deriveAuthKey(newPin, authSalt);
  const kek = await deriveKek(newPin, kdfSalt);
  const wrappedDek = await wrapDek(vaultKey, kek);

  const recoveryCode = generateRecoveryCode();
  const recoveryWrappedDek = await wrapDek(
    vaultKey,
    await deriveRecoveryKek(recoveryCode, kdfSalt)
  );
  const newVerifier = await recoveryVerifier(recoveryCode);

  const auth = await post<AuthResponse>("/api/auth/recover", {
    phone,
    recovery_hash: verifier,
    auth_salt: authSalt,
    auth_key: authKey,
    kdf_salt: kdfSalt,
    wrapped_dek: wrappedDek,
    record_key: prepared.record_key ?? undefined,
    recovery_wrapped_dek: recoveryWrappedDek,
    new_recovery_hash: newVerifier
  });

  const sessionVaultKey = await importKey(await exportKey(vaultKey));
  const sessionDek = prepared.record_key
    ? await importKey(await exportKey(dek))
    : sessionVaultKey;
  const account: AccountMeta = {
    phone,
    authSalt,
    kdfSalt,
    wrappedDek,
    recordKey: prepared.record_key ?? null
  };
  saveAccount(account);
  return {
    session: { token: auth.token, vaultKey: sessionVaultKey, dek: sessionDek, account },
    recoveryCode
  };
}

