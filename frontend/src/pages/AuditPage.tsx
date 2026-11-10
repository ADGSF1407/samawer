import { useEffect, useState } from "react";

import { listAudit, type AuditEvent } from "../lib/api";
import { formatDateTime } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { useSession } from "../lib/session-context";

export function AuditPage() {
  const { t } = useI18n();
  const { session } = useSession();
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!session) return;
      try {
        const rows = await listAudit(session);
        if (!active) return;
        setEvents(rows);
        setStatus("ready");
      } catch (err) {
        if (!active) return;
        setError((err as Error).message);
        setStatus("error");
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [session]);

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h1>{t("audit.title")}</h1>
        </div>
      </div>

      {status === "loading" && <p className="muted">{t("common.loading")}</p>}
      {status === "error" && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}

      <article className="card">
        {events.length === 0 && status === "ready" ? (
          <p className="muted">{t("audit.empty")}</p>
        ) : (
          <ul className="record-list">
            {events.map((event) => (
              <li key={event.id} className="record-item">
                <div>
                  <p className="record-title">
                    {event.event === "view" ? t("audit.view") : event.event}
                  </p>
                  <p className="muted small">{event.label}</p>
                </div>
                <span className="muted small">{formatDateTime(event.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </article>
    </section>
  );
}
