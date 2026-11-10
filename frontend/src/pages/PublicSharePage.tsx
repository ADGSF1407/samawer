import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { fetchPublicShare } from "../lib/api";
import { decryptJson, importKey } from "../lib/crypto";
import { formatDateTime } from "../lib/format";
import { useI18n } from "../lib/i18n";
import type { EmergencyPayload } from "../lib/records";

function Block({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="public-block">
      <h2>{title}</h2>
      <ul>
        {items.map((item, index) => (
          <li key={`${item}-${index}`}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export function PublicSharePage() {
  const { token = "" } = useParams();
  const { t } = useI18n();
  const [payload, setPayload] = useState<EmergencyPayload | null>(null);
  const [expiresAt, setExpiresAt] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const run = async () => {
      const rawKey = window.location.hash.replace(/^#/, "");
      if (!rawKey) {
        if (active) {
          setError(t("public.unreadable"));
          setLoading(false);
        }
        return;
      }
      try {
        const share = await fetchPublicShare(token);
        const key = await importKey(rawKey);
        const data = await decryptJson<EmergencyPayload>(key, {
          iv: share.iv,
          ciphertext: share.ciphertext
        });
        if (!active) return;
        setPayload(data);
        setExpiresAt(share.expires_at);
      } catch (err) {
        if (active) setError((err as Error).message || t("public.unreadable"));
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [token, t]);

  return (
    <div className="public-shell">
      <header className="public-header">
        <span className="brand-mark" aria-hidden="true">
          +
        </span>
        <span className="brand">{t("app.name")}</span>
      </header>

      <section className="card">
        <h1>{t("public.title")}</h1>
        {loading && <p className="muted">{t("common.loading")}</p>}
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        {payload && (
          <>
            {payload.profile && (
              <div className="public-profile">
                <p className="profile-name">{payload.profile.name || t("records.profile")}</p>
                <p className="muted">
                  {[
                    payload.profile.bloodType && `Groupe ${payload.profile.bloodType}`,
                    payload.profile.phone
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            )}
            <Block
              title={t("records.allergies")}
              items={payload.allergies.map(
                (item) =>
                  `${item.name}${item.severity ? ` — ${item.severity}` : ""}${
                    item.reaction ? ` (${item.reaction})` : ""
                  }`
              )}
            />
            <Block
              title={t("records.conditions")}
              items={payload.conditions.map(
                (item) => `${item.name}${item.since ? ` (${item.since})` : ""}`
              )}
            />
            <Block
              title={t("records.medications")}
              items={payload.medications.map(
                (item) =>
                  `${item.name}${item.dose ? ` · ${item.dose}` : ""}${
                    item.frequency ? ` · ${item.frequency}` : ""
                  }`
              )}
            />
            <Block
              title={t("records.observations")}
              items={payload.observations.map(
                (item) => `${item.kind}: ${item.value} ${item.unit}`.trim()
              )}
            />
            <p className="muted small">
              {t("public.expires")} {formatDateTime(expiresAt)}
            </p>
          </>
        )}
      </section>
    </div>
  );
}
