import { NavLink, Outlet } from "react-router-dom";

import { useI18n } from "../lib/i18n";
import { useSession } from "../lib/session-context";

const linkClass = ({ isActive }: { isActive: boolean }) =>
  isActive ? "nav-link nav-link-active" : "nav-link";

export function Layout() {
  const { t, lang, setLang } = useI18n();
  const { logout } = useSession();

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-brand">
          <span className="brand-mark" aria-hidden="true">
            +
          </span>
          <span className="brand">{t("app.name")}</span>
        </div>
        <nav className="nav" aria-label="Navigation principale">
          <NavLink to="/" end className={linkClass}>
            {t("nav.records")}
          </NavLink>
          <NavLink to="/share" className={linkClass}>
            {t("nav.share")}
          </NavLink>
          <NavLink to="/audit" className={linkClass}>
            {t("nav.audit")}
          </NavLink>
          <NavLink to="/settings" className={linkClass}>
            {t("nav.settings")}
          </NavLink>
        </nav>
        <div className="topbar-actions">
          <button
            type="button"
            className="ghost"
            onClick={() => setLang(lang === "fr" ? "wo" : "fr")}
            aria-label="Changer de langue"
          >
            {lang === "fr" ? "WO" : "FR"}
          </button>
          <button type="button" className="ghost" onClick={logout}>
            {t("nav.logout")}
          </button>
        </div>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
