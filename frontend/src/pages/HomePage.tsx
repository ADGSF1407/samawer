import { useCallback, useEffect, useState } from "react";

import { RecordForm } from "../components/RecordForm";
import { isNetworkError, listRecords } from "../lib/api";
import { decryptJson, encryptJson } from "../lib/crypto";
import { useI18n } from "../lib/i18n";
import {
  forcePendingUpdates,
  pendingCount,
  queueCreate,
  queueDelete,
  queueUpdate,
  readCachedRecords,
  replaceServerRecords,
  syncOutbox,
  type LocalRecord
} from "../lib/offline";
import {
  emptyRecord,
  summarize,
  type RecordData,
  type RecordType
} from "../lib/records";
import { useSession } from "../lib/session-context";

interface DecryptedRecord {
  row: LocalRecord;
  data: RecordData;
}

type Groups = Record<RecordType, DecryptedRecord[]>;

function emptyGroups(): Groups {
  return { profile: [], allergy: [], condition: [], medication: [], observation: [] };
}

const sections: { type: RecordType; labelKey: string }[] = [
  { type: "allergy", labelKey: "records.allergies" },
  { type: "condition", labelKey: "records.conditions" },
  { type: "medication", labelKey: "records.medications" },
  { type: "observation", labelKey: "records.observations" }
];

export function HomePage() {
  const { t } = useI18n();
  const { session } = useSession();
  const [groups, setGroups] = useState<Groups>(emptyGroups);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<{
    type: RecordType;
    id?: string;
    data: RecordData;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [pending, setPending] = useState(0);
  const [conflict, setConflict] = useState(false);

  const applyRecords = useCallback(
    async (rows: LocalRecord[]) => {
      if (!session) return;
      const decrypted = await Promise.all(
        rows
          .filter((row) => row.pending !== "delete")
          .map(async (row) => ({
            row,
            data: await decryptJson<RecordData>(session.dek, {
              iv: row.iv,
              ciphertext: row.ciphertext
            })
          }))
      );
      const next = emptyGroups();
      for (const item of decrypted) {
        const type = item.row.type as RecordType;
        if (next[type]) next[type].push(item);
      }
      setGroups(next);
    },
    [session]
  );

  const reload = useCallback(async () => {
    if (!session) return;
    const account = session.account.phone;
    setStatus("loading");
    setError("");

    const cached = await readCachedRecords(account);
    if (cached.length > 0) await applyRecords(cached);
    setPending(await pendingCount(account));

    if (!session.token) {
      setOffline(true);
      setStatus("ready");
      return;
    }

    try {
      const result = await syncOutbox(session);
      const rows = await listRecords(session);
      const merged = await replaceServerRecords(account, rows);
      await applyRecords(merged);
      setPending(result.pending);
      setConflict(result.conflict);
      setOffline(false);
      setStatus("ready");
    } catch (err) {
      if (isNetworkError(err)) {
        setOffline(true);
        setStatus("ready");
      } else {
        setError((err as Error).message);
        setStatus("error");
      }
    }
  }, [session, applyRecords]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    const handleOnline = () => void reload();
    const handleOffline = () => setOffline(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [reload]);

  const labelFor = (type: RecordType) =>
    type === "profile" ? t("records.profile") : t(sections.find((s) => s.type === type)?.labelKey ?? "");

  const save = async (data: RecordData) => {
    if (!session || !editing) return;
    setBusy(true);
    setError("");
    try {
      const account = session.account.phone;
      const encrypted = await encryptJson(session.dek, data);
      if (editing.id) {
        await queueUpdate(account, editing.id, editing.type, encrypted);
      } else {
        await queueCreate(account, editing.type, encrypted);
      }
      setEditing(null);
      if (session.token) {
        await syncOutbox(session).catch(() => undefined);
      }
      await reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!session) return;
    if (!window.confirm(t("records.confirmDelete"))) return;
    try {
      await queueDelete(session.account.phone, id);
      if (session.token) {
        await syncOutbox(session).catch(() => undefined);
      }
      await reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const forceSync = async () => {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      await forcePendingUpdates(session);
      await reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const profile = groups.profile[0];

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h1>{t("records.title")}</h1>
          <p className="muted">{session?.account.phone}</p>
        </div>
      </div>

      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}

      {offline && (
        <p className="alert" role="status">
          {t("offline.banner")}
        </p>
      )}

      {pending > 0 && (
        <p className="muted" role="status">
          {t("offline.pending").replace("{n}", String(pending))}
        </p>
      )}

      {conflict && (
        <div className="alert" role="alert">
          <p>{t("offline.conflict")}</p>
          <button type="button" className="ghost" disabled={busy} onClick={() => void forceSync()}>
            {t("offline.force")}
          </button>
        </div>
      )}

      <article className="card profile-card">
        <div className="card-head">
          <h2>{t("records.profile")}</h2>
          {!profile && (
            <button
              type="button"
              className="ghost"
              onClick={() => setEditing({ type: "profile", data: emptyRecord("profile") })}
            >
              {t("records.add")}
            </button>
          )}
        </div>
        {profile ? (
          <>
            <p className="profile-name">{summarize("profile", profile.data).title}</p>
            <p className="muted">
              {summarize("profile", profile.data).subtitle || "Complétez votre profil."}
            </p>
            <div className="row-actions">
              <button
                type="button"
                className="ghost"
                onClick={() => setEditing({ type: "profile", id: profile.row.id, data: profile.data })}
              >
                {t("records.edit")}
              </button>
              <button type="button" className="danger" onClick={() => void remove(profile.row.id)}>
                {t("records.delete")}
              </button>
            </div>
          </>
        ) : (
          <p className="muted">{t("records.empty")}</p>
        )}
      </article>

      {status === "loading" && <p className="muted">{t("common.loading")}</p>}

      {sections.map((section) => (
        <article key={section.type} className="card">
          <div className="card-head">
            <h2>{t(section.labelKey)}</h2>
            <button
              type="button"
              className="ghost"
              onClick={() => setEditing({ type: section.type, data: emptyRecord(section.type) })}
            >
              {t("records.add")}
            </button>
          </div>
          {groups[section.type].length === 0 ? (
            <p className="muted">{t("records.empty")}</p>
          ) : (
            <ul className="record-list">
              {groups[section.type].map((item) => {
                const summary = summarize(section.type, item.data);
                return (
                  <li key={item.row.id} className="record-item">
                    <div>
                      <p className="record-title">{summary.title}</p>
                      {summary.subtitle && <p className="muted">{summary.subtitle}</p>}
                    </div>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="ghost"
                        onClick={() =>
                          setEditing({ type: section.type, id: item.row.id, data: item.data })
                        }
                      >
                        {t("records.edit")}
                      </button>
                      <button
                        type="button"
                        className="danger"
                        onClick={() => void remove(item.row.id)}
                      >
                        {t("records.delete")}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </article>
      ))}

      {editing && (
        <div className="modal" role="dialog" aria-modal="true" aria-label={labelFor(editing.type)}>
          <div className="modal-panel">
            <h2>
              {editing.id ? t("records.edit") : t("records.add")} · {labelFor(editing.type)}
            </h2>
            <RecordForm
              type={editing.type}
              initial={editing.data}
              busy={busy}
              onSubmit={(data) => void save(data)}
              onCancel={() => setEditing(null)}
            />
          </div>
        </div>
      )}
    </section>
  );
}
