import { useCallback, useEffect, useState } from "react";

import { QrCode } from "../components/QrCode";
import {
  createShare,
  listRecords,
  listShares,
  revokeShare,
  type ApiShare
} from "../lib/api";
import { decryptJson, encryptJson, exportKey, generateDek } from "../lib/crypto";
import { formatDateTime, isPast } from "../lib/format";
import { useI18n } from "../lib/i18n";
import {
  buildEmergencySummary,
  type RecordData,
  type RecordType
} from "../lib/records";
import { useSession } from "../lib/session-context";

type Groups = Record<RecordType, RecordData[]>;

function emptyGroups(): Groups {
  return { profile: [], allergy: [], condition: [], medication: [], observation: [] };
}

const durations = [
  { value: 900, labelKey: "share.duration15" },
  { value: 86400, labelKey: "share.duration24" },
  { value: 604800, labelKey: "share.duration7" }
];

interface CreatedShareLink {
  link: string;
  label: string;
  expiresAt: string;
}

export function SharePage() {
  const { t } = useI18n();
  const { session } = useSession();
  const [shares, setShares] = useState<ApiShare[]>([]);
  const [label, setLabel] = useState("");
  const [ttl, setTtl] = useState(86400);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<CreatedShareLink | null>(null);
  const [copied, setCopied] = useState(false);

  const reload = useCallback(async () => {
    if (!session) return;
    try {
      setShares(await listShares(session));
    } catch (err) {
      setError((err as Error).message);
    }
  }, [session]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const create = async () => {
    if (!session) return;
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      const rows = await listRecords(session);
      const groups = emptyGroups();
      for (const row of rows) {
        const type = row.type as RecordType;
        if (!groups[type]) continue;
        groups[type].push(
          await decryptJson<RecordData>(session.dek, {
            iv: row.iv,
            ciphertext: row.ciphertext
          })
        );
      }
      const payload = buildEmergencySummary(groups);
      const shareKey = await generateDek();
      const encrypted = await encryptJson(shareKey, payload);
      const result = await createShare(
        session,
        encrypted,
        label.trim() || t("share.emergency"),
        ttl
      );
      const key = await exportKey(shareKey);
      setCreated({
        link: `${window.location.origin}/s/${result.token}#${key}`,
        label: result.label,
        expiresAt: result.expires_at
      });
      setLabel("");
      await reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const revoke = async (id: string) => {
    if (!session) return;
    try {
      await revokeShare(session, id);
      await reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h1>{t("share.title")}</h1>
          <p className="muted">{t("share.subtitle")}</p>
        </div>
      </div>

      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}

      <article className="card">
        <div className="card-head">
          <h2>{t("share.create")}</h2>
        </div>
        <div className="share-form">
          <label className="field" htmlFor="share-label">
            <span>{t("share.label")}</span>
            <input
              id="share-label"
              value={label}
              placeholder={t("share.emergency")}
              onChange={(event) => setLabel(event.target.value)}
            />
          </label>
          <label className="field" htmlFor="share-duration">
            <span>{t("share.duration")}</span>
            <select
              id="share-duration"
              value={ttl}
              onChange={(event) => setTtl(Number(event.target.value))}
            >
              {durations.map((duration) => (
                <option key={duration.value} value={duration.value}>
                  {t(duration.labelKey)}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="primary" onClick={() => void create()} disabled={busy}>
            {busy ? t("common.loading") : t("share.create")}
          </button>
        </div>
        <p className="muted small">{t("share.warning")}</p>

        {created && (
          <div className="share-result">
            <QrCode value={created.link} />
            <div className="share-result-body">
              <p className="record-title">{created.label}</p>
              <p className="muted small">
                {t("share.expires")} {formatDateTime(created.expiresAt)}
              </p>
              <label className="field" htmlFor="share-link">
                <span>{t("share.link")}</span>
                <input id="share-link" readOnly value={created.link} onFocus={(e) => e.target.select()} />
              </label>
              <button type="button" className="ghost" onClick={() => void copy()}>
                {copied ? t("share.copied") : t("share.copy")}
              </button>
            </div>
          </div>
        )}
      </article>

      <article className="card">
        <div className="card-head">
          <h2>{t("share.title")}</h2>
        </div>
        {shares.length === 0 ? (
          <p className="muted">{t("share.empty")}</p>
        ) : (
          <ul className="record-list">
            {shares.map((share) => {
              const status = share.revoked
                ? t("share.revoked")
                : isPast(share.expires_at)
                  ? t("public.expired")
                  : t("share.active");
              return (
                <li key={share.id} className="record-item">
                  <div>
                    <p className="record-title">{share.label}</p>
                    <p className="muted small">
                      {t("share.expires")} {formatDateTime(share.expires_at)} · {status}
                    </p>
                  </div>
                  {!share.revoked && (
                    <button
                      type="button"
                      className="danger"
                      onClick={() => void revoke(share.id)}
                    >
                      {t("share.revoke")}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </article>
    </section>
  );
}
