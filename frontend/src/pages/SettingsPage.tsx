import { useState, type FormEvent } from "react";

import { useI18n } from "../lib/i18n";
import { useSession } from "../lib/session-context";

export function SettingsPage() {
  const { t } = useI18n();
  const { session, changePin, rotate } = useSession();
  const [oldPin, setOldPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [rotateError, setRotateError] = useState("");
  const [rotateDone, setRotateDone] = useState(false);

  if (!session) return null;
  const offline = !session.token;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setDone(false);
    if (newPin !== confirmPin) {
      setError(t("settings.mismatch"));
      return;
    }
    setBusy(true);
    try {
      await changePin(oldPin, newPin);
      setOldPin("");
      setNewPin("");
      setConfirmPin("");
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submitRotation = async () => {
    setRotateError("");
    setRotateDone(false);
    setRotating(true);
    try {
      await rotate();
      setRotateDone(true);
    } catch (err) {
      setRotateError((err as Error).message);
    } finally {
      setRotating(false);
    }
  };

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h1>{t("settings.title")}</h1>
          <p className="muted">{t("settings.subtitle")}</p>
        </div>
      </div>

      {offline && (
        <p className="alert" role="status">
          {t("settings.offline")}
        </p>
      )}

      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {done && (
        <p className="alert success" role="status">
          {t("settings.success")}
        </p>
      )}

      <article className="card">
        <div className="card-head">
          <h2>{t("settings.pinTitle")}</h2>
        </div>
        <p className="muted small">{t("settings.pinHint")}</p>
        <form className="share-form" onSubmit={submit}>
          <label className="field" htmlFor="old-pin">
            <span>{t("settings.oldPin")}</span>
            <input
              id="old-pin"
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              value={oldPin}
              onChange={(event) => setOldPin(event.target.value)}
              required
            />
          </label>
          <label className="field" htmlFor="new-pin">
            <span>{t("settings.newPin")}</span>
            <input
              id="new-pin"
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              value={newPin}
              onChange={(event) => setNewPin(event.target.value)}
              minLength={6}
              required
            />
          </label>
          <label className="field" htmlFor="confirm-pin">
            <span>{t("settings.confirmPin")}</span>
            <input
              id="confirm-pin"
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              value={confirmPin}
              onChange={(event) => setConfirmPin(event.target.value)}
              minLength={6}
              required
            />
          </label>
          <button type="submit" className="primary" disabled={busy || offline}>
            {busy ? t("settings.working") : t("settings.submit")}
          </button>
        </form>
      </article>

      <article className="card">
        <div className="card-head">
          <h2>{t("settings.rotateTitle")}</h2>
        </div>
        <p className="muted small">{t("settings.rotateHint")}</p>
        {rotateError && (
          <p className="alert" role="alert">
            {rotateError}
          </p>
        )}
        {rotateDone && (
          <p className="alert success" role="status">
            {t("settings.rotateSuccess")}
          </p>
        )}
        <button
          type="button"
          className="primary"
          onClick={submitRotation}
          disabled={rotating || busy || offline}
        >
          {rotating ? t("settings.rotateWorking") : t("settings.rotateAction")}
        </button>
      </article>
    </section>
  );
}
