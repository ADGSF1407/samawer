import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";

import { useI18n } from "../lib/i18n";
import { useSession } from "../lib/session-context";

type Mode = "login" | "register" | "recover";

export function AuthPage() {
  const { t } = useI18n();
  const { session, account, register, login, unlock, recover, forget } = useSession();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("login");
  const [phone, setPhone] = useState(account?.phone ?? "");
  const [pin, setPin] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");

  if (session && !recoveryCode) return <Navigate to="/" replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "recover") {
        const next = await recover(account?.phone ?? phone.trim(), code, pin);
        setRecoveryCode(next);
      } else if (account) {
        await unlock(pin);
      } else if (mode === "register") {
        const next = await register(phone.trim(), pin);
        setRecoveryCode(next);
      } else {
        await login(phone.trim(), pin);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (recoveryCode) {
    return (
      <div className="auth-shell">
        <section className="card auth-card">
          <h1>{t("auth.recoveryTitle")}</h1>
          <p className="muted">{t("auth.recoveryHint")}</p>
          <p className="recovery-code" data-testid="recovery-code">
            {recoveryCode}
          </p>
          <button
            type="button"
            className="primary"
            onClick={() => {
              setRecoveryCode("");
              navigate("/", { replace: true });
            }}
          >
            {t("auth.saved")}
          </button>
        </section>
      </div>
    );
  }

  const heading = account
    ? t("auth.unlockTitle")
    : mode === "recover"
      ? t("auth.recoverHeading")
      : null;

  return (
    <div className="auth-shell">
      <section className="auth-hero">
        <span className="brand-mark" aria-hidden="true">
          +
        </span>
        <h1>{t("app.name")}</h1>
        <p>{t("app.tagline")}</p>
      </section>

      <section className="card auth-card">
        {heading ? (
          <h2>{heading}</h2>
        ) : (
          <div className="tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              className={mode === "login" ? "tab tab-active" : "tab"}
              onClick={() => {
                setMode("login");
                setError("");
              }}
            >
              {t("auth.login")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              className={mode === "register" ? "tab tab-active" : "tab"}
              onClick={() => {
                setMode("register");
                setError("");
              }}
            >
              {t("auth.register")}
            </button>
          </div>
        )}

        <form onSubmit={(event) => void submit(event)} className="auth-form">
          {account ? (
            <p className="muted">{account.phone}</p>
          ) : (
            <label className="field" htmlFor="phone">
              <span>{t("auth.phone")}</span>
              <input
                id="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="+221 77 000 00 00"
                value={phone}
                required
                onChange={(event) => setPhone(event.target.value)}
              />
            </label>
          )}

          {mode === "recover" && (
            <label className="field" htmlFor="recovery-code">
              <span>{t("auth.recoveryCode")}</span>
              <input
                id="recovery-code"
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"
                value={code}
                required
                onChange={(event) => setCode(event.target.value)}
              />
            </label>
          )}

          <label className="field" htmlFor="pin">
            <span>{mode === "recover" ? t("auth.newPin") : t("auth.pin")}</span>
            <input
              id="pin"
              type="password"
              inputMode="numeric"
              autoComplete={mode === "register" || mode === "recover" ? "new-password" : "current-password"}
              minLength={6}
              value={pin}
              required
              onChange={(event) => setPin(event.target.value)}
            />
          </label>

          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="primary" disabled={busy}>
            {busy
              ? t("auth.working")
              : mode === "recover"
                ? t("auth.recoverSubmit")
                : account
                  ? t("auth.submitLogin")
                  : mode === "register"
                    ? t("auth.submitRegister")
                    : t("auth.submitLogin")}
          </button>
        </form>

        {mode === "recover" ? (
          <button
            type="button"
            className="link-button"
            onClick={() => {
              setMode("login");
              setError("");
              setCode("");
              setPin("");
            }}
          >
            {t("auth.backToLogin")}
          </button>
        ) : (
          <button
            type="button"
            className="link-button"
            onClick={() => {
              setMode("recover");
              setError("");
              setPin("");
            }}
          >
            {t("auth.recoverLink")}
          </button>
        )}

        {account && mode !== "recover" && (
          <button
            type="button"
            className="link-button"
            onClick={() => {
              void forget();
              setPhone("");
              setPin("");
              setMode("login");
            }}
          >
            {t("auth.switch")}
          </button>
        )}
      </section>
    </div>
  );
}
