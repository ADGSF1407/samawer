import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from "idb";

import {
  ApiError,
  createRecord,
  deleteRecord,
  listRecords,
  updateRecord,
  type ApiRecord
} from "./api";
import type { Session } from "./session";

export type PendingKind = "create" | "update" | "delete";

export interface LocalRecord {
  key: string;
  account: string;
  id: string;
  type: string;
  iv: string;
  ciphertext: string;
  version: number;
  created_at: string;
  updated_at: string;
  pending: PendingKind | null;
}

export interface OutboxOp {
  id: string;
  account: string;
  kind: PendingKind;
  recordId: string;
  type: string;
  iv: string;
  ciphertext: string;
  version: number | null;
  createdAt: string;
}

export interface SyncResult {
  synced: number;
  pending: number;
  conflict: boolean;
}

interface SamawerDB extends DBSchema {
  records: {
    key: string;
    value: LocalRecord;
    indexes: { account: string };
  };
  outbox: {
    key: string;
    value: OutboxOp;
    indexes: { account: string };
  };
}

const DB_NAME = "samawer-offline";
const DB_VERSION = 1;

let connection: Promise<IDBPDatabase<SamawerDB>> | null = null;

function database(): Promise<IDBPDatabase<SamawerDB>> {
  if (!connection) {
    connection = openDB<SamawerDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        const records = db.createObjectStore("records", { keyPath: "key" });
        records.createIndex("account", "account");
        const outbox = db.createObjectStore("outbox", { keyPath: "id" });
        outbox.createIndex("account", "account");
      }
    });
  }
  return connection;
}

export async function resetOfflineDb(): Promise<void> {
  if (connection) {
    (await connection).close();
    connection = null;
  }
  await deleteDB(DB_NAME);
}

function recordKey(account: string, id: string): string {
  return `${account}|${id}`;
}

function toLocal(account: string, row: ApiRecord): LocalRecord {
  return {
    key: recordKey(account, row.id),
    account,
    id: row.id,
    type: row.type,
    iv: row.iv,
    ciphertext: row.ciphertext,
    version: row.version,
    created_at: row.created_at,
    updated_at: row.updated_at,
    pending: null
  };
}

export async function readCachedRecords(account: string): Promise<LocalRecord[]> {
  const db = await database();
  const rows = await db.getAllFromIndex("records", "account", account);
  return rows.sort((left, right) => right.updated_at.localeCompare(left.updated_at));
}

export async function replaceServerRecords(
  account: string,
  rows: ApiRecord[]
): Promise<LocalRecord[]> {
  const db = await database();
  const tx = db.transaction(["records"], "readwrite");
  const store = tx.objectStore("records");
  const existing = await store.index("account").getAll(account);
  const pending = new Set(existing.filter((row) => row.pending).map((row) => row.id));

  for (const row of existing) {
    if (!row.pending) await store.delete(row.key);
  }
  for (const row of rows) {
    if (pending.has(row.id)) continue;
    await store.put(toLocal(account, row));
  }
  await tx.done;
  return readCachedRecords(account);
}

export async function pendingCount(account: string): Promise<number> {
  const db = await database();
  const rows = await db.getAllFromIndex("records", "account", account);
  return rows.filter((row) => row.pending).length;
}

export async function clearAccount(account: string): Promise<void> {
  const db = await database();
  const tx = db.transaction(["records", "outbox"], "readwrite");
  const records = await tx.objectStore("records").index("account").getAllKeys(account);
  for (const key of records) await tx.objectStore("records").delete(key);
  const ops = await tx.objectStore("outbox").index("account").getAllKeys(account);
  for (const key of ops) await tx.objectStore("outbox").delete(key);
  await tx.done;
}

export async function queueCreate(
  account: string,
  type: string,
  encrypted: { iv: string; ciphertext: string }
): Promise<LocalRecord> {
  const db = await database();
  const now = new Date().toISOString();
  const id = `local-${crypto.randomUUID()}`;
  const record: LocalRecord = {
    key: recordKey(account, id),
    account,
    id,
    type,
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
    version: 0,
    created_at: now,
    updated_at: now,
    pending: "create"
  };
  const op: OutboxOp = {
    id: crypto.randomUUID(),
    account,
    kind: "create",
    recordId: id,
    type,
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
    version: null,
    createdAt: now
  };
  const tx = db.transaction(["records", "outbox"], "readwrite");
  await tx.objectStore("records").put(record);
  await tx.objectStore("outbox").put(op);
  await tx.done;
  return record;
}

export async function queueUpdate(
  account: string,
  id: string,
  type: string,
  encrypted: { iv: string; ciphertext: string }
): Promise<LocalRecord | null> {
  const db = await database();
  const tx = db.transaction(["records", "outbox"], "readwrite");
  const records = tx.objectStore("records");
  const outbox = tx.objectStore("outbox");
  const key = recordKey(account, id);
  const record = await records.get(key);
  if (!record || record.pending === "delete") {
    await tx.done;
    return null;
  }

  const now = new Date().toISOString();
  const next: LocalRecord = {
    ...record,
    type,
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
    updated_at: now,
    pending: record.pending === "create" ? "create" : "update"
  };
  await records.put(next);

  const ops = await outbox.index("account").getAll(account);
  const existing = ops.find(
    (op) => op.recordId === id && (op.kind === "create" || op.kind === "update")
  );
  if (existing) {
    await outbox.put({ ...existing, type, iv: encrypted.iv, ciphertext: encrypted.ciphertext });
  } else {
    await outbox.put({
      id: crypto.randomUUID(),
      account,
      kind: "update",
      recordId: id,
      type,
      iv: encrypted.iv,
      ciphertext: encrypted.ciphertext,
      version: record.version,
      createdAt: now
    });
  }
  await tx.done;
  return next;
}

export async function queueDelete(account: string, id: string): Promise<void> {
  const db = await database();
  const tx = db.transaction(["records", "outbox"], "readwrite");
  const records = tx.objectStore("records");
  const outbox = tx.objectStore("outbox");
  const key = recordKey(account, id);
  const record = await records.get(key);
  if (!record) {
    await tx.done;
    return;
  }

  const ops = await outbox.index("account").getAll(account);
  if (record.pending === "create") {
    await records.delete(key);
    for (const op of ops) {
      if (op.recordId === id) await outbox.delete(op.id);
    }
  } else {
    await records.put({
      ...record,
      pending: "delete",
      updated_at: new Date().toISOString()
    });
    for (const op of ops) {
      if (op.recordId === id && op.kind !== "delete") await outbox.delete(op.id);
    }
    if (!ops.some((op) => op.recordId === id && op.kind === "delete")) {
      await outbox.put({
        id: crypto.randomUUID(),
        account,
        kind: "delete",
        recordId: id,
        type: record.type,
        iv: "",
        ciphertext: "",
        version: record.version,
        createdAt: new Date().toISOString()
      });
    }
  }
  await tx.done;
}

async function commitCreate(
  session: Session,
  account: string,
  op: OutboxOp,
  row: ApiRecord
): Promise<void> {
  const db = await database();
  const latest = await db.get("outbox", op.id);
  const local = await db.get("records", recordKey(account, op.recordId));

  if (!latest && !local) {
    await deleteRecord(session, row.id);
    return;
  }

  let finalRow = row;
  if (
    latest &&
    (latest.iv !== op.iv || latest.ciphertext !== op.ciphertext || latest.type !== op.type)
  ) {
    finalRow = await updateRecord(
      session,
      row.id,
      latest.type,
      { iv: latest.iv, ciphertext: latest.ciphertext },
      row.version
    );
  }

  const tx = db.transaction(["records", "outbox"], "readwrite");
  await tx.objectStore("records").delete(recordKey(account, op.recordId));
  await tx.objectStore("records").put(toLocal(account, finalRow));
  if (latest) await tx.objectStore("outbox").delete(latest.id);
  await tx.done;
}

async function commitUpdate(
  account: string,
  op: OutboxOp,
  row: ApiRecord
): Promise<void> {
  const db = await database();
  const latest = await db.get("outbox", op.id);
  const local = await db.get("records", recordKey(account, op.recordId));

  const tx = db.transaction(["records", "outbox"], "readwrite");
  const store = tx.objectStore("records");
  if (latest && (latest.iv !== op.iv || latest.ciphertext !== op.ciphertext)) {
    await store.put({
      ...toLocal(account, row),
      type: latest.type,
      iv: latest.iv,
      ciphertext: latest.ciphertext,
      pending: "update"
    });
  } else if (!latest && local?.pending === "delete") {
    await store.put({ ...toLocal(account, row), pending: "delete" });
  } else {
    await store.put(toLocal(account, row));
    if (latest) await tx.objectStore("outbox").delete(latest.id);
  }
  await tx.done;
}

async function commitDelete(account: string, recordId: string, opId: string): Promise<void> {
  const db = await database();
  const tx = db.transaction(["records", "outbox"], "readwrite");
  await tx.objectStore("records").delete(recordKey(account, recordId));
  await tx.objectStore("outbox").delete(opId);
  await tx.done;
}

export async function syncOutbox(session: Session): Promise<SyncResult> {
  const account = session.account.phone;
  if (!session.token) {
    return { synced: 0, pending: await pendingCount(account), conflict: false };
  }

  const db = await database();
  const queued = await db.getAllFromIndex("outbox", "account", account);
  queued.sort((left, right) => left.createdAt.localeCompare(right.createdAt));

  let synced = 0;
  let conflict = false;
  for (const op of queued) {
    const current = await db.get("outbox", op.id);
    if (!current) continue;

    try {
      if (current.kind === "create") {
        const row = await createRecord(session, current.type, {
          iv: current.iv,
          ciphertext: current.ciphertext
        });
        await commitCreate(session, account, current, row);
      } else if (current.kind === "update") {
        const row = await updateRecord(
          session,
          current.recordId,
          current.type,
          { iv: current.iv, ciphertext: current.ciphertext },
          current.version ?? 0
        );
        await commitUpdate(account, current, row);
      } else {
        await deleteRecord(session, current.recordId, current.version ?? undefined);
        await commitDelete(account, current.recordId, current.id);
      }
      synced += 1;
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        conflict = true;
        break;
      }
      if (error instanceof ApiError && error.status === 404) {
        if (current.kind === "delete") {
          await commitDelete(account, current.recordId, current.id);
          synced += 1;
          continue;
        }
        if (current.kind === "update") {
          const row = await createRecord(session, current.type, {
            iv: current.iv,
            ciphertext: current.ciphertext
          });
          await commitCreate(session, account, current, row);
          synced += 1;
          continue;
        }
      }
      break;
    }
  }

  return { synced, pending: await pendingCount(account), conflict };
}

export async function forcePendingUpdates(session: Session): Promise<SyncResult> {
  if (!session.token) throw new ApiError(0, "Session hors-ligne.");
  const account = session.account.phone;
  const rows = await listRecords(session);
  const versions = new Map(rows.map((row) => [row.id, row.version]));
  const db = await database();
  const queued = await db.getAllFromIndex("outbox", "account", account);

  const tx = db.transaction("outbox", "readwrite");
  for (const op of queued) {
    if (op.kind === "create") continue;
    const version = versions.get(op.recordId);
    if (version === undefined) continue;
    await tx.store.put({ ...op, version });
  }
  await tx.done;
  return syncOutbox(session);
}
