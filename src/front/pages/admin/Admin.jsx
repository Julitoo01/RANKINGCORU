import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { authFetch } from "../../utils/authFetch";
import { translations } from "../../i18n/translations";


// Iconos de línea, como los del menú.
const ADMIN_ICON_PATHS = {
  euro: "M17 6.5A6 6 0 1 0 17 17.5M4 10h9M4 14h9",
  users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-3.9 3.1-6.5 7-6.5s7 2.6 7 6.5M16 3.5a4 4 0 0 1 0 7.5M22 21c0-3-1.8-5.3-4.5-6.1",
  calendar: "M4 6h16v15H4zM4 10h16M8 3v4M16 3v4",
  ball: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM6 8c3 1 5 4 4.5 8M18 16c-3-1-5-4-4.5-8",
  list: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  trophy: "M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6",
};

const AdminIcon = ({ name }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path
      d={ADMIN_ICON_PATHS[name]}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const Admin = () => {
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const [language, setLanguage] = useState(localStorage.getItem("language") || "es");
  const t = translations[language] || translations.es;
  const storedUser = localStorage.getItem("user");
  let user = null;
  try {
    if (storedUser && storedUser !== "undefined") {
      user = JSON.parse(storedUser);
    }
  } catch (error) {
    console.error("Error leyendo user de localStorage:", error);
    localStorage.removeItem("user");
    localStorage.removeItem("token");
    localStorage.removeItem("profile");
    user = null;
  }

  const [nextSeasonName, setNextSeasonName] = useState("");
  const [closingSeason, setClosingSeason] = useState(false);
  const [confirmingClose, setConfirmingClose] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const handleLanguageChanged = () => {
      setLanguage(localStorage.getItem("language") || "es");
    };

    window.addEventListener("languageChanged", handleLanguageChanged);
    return () => {
      window.removeEventListener("languageChanged", handleLanguageChanged);
    };
  }, []);
  const closeSeason = async (event) => {
    event.preventDefault();
    setMessage("");
    setError("");
    if (!confirmingClose) {
      setConfirmingClose(true);
      return;
    }

    setConfirmingClose(false);
    try {
      setClosingSeason(true);
      const data = await authFetch(`${backendUrl}/api/admin/seasons/close`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        // Vacío = el backend usa el cuatrimestre siguiente (p. ej. "Enero–Abril 2027").
        body: JSON.stringify({
          next_season_name: nextSeasonName.trim(),
        }),
      });

      if (!data) return;
      setMessage(`${t.admin.closeSeasonSuccess} ${data.new_season?.name || nextSeasonName}`);
      setNextSeasonName("");
    } catch (error) {
      console.error(error);
      setError(error.message || t.admin.closeSeasonError);
    } finally {
      setClosingSeason(false);
    }
  };

  return (
    <section className="admin-page">
      {/* Cabecera como el resto de pantallas: título y una línea */}
      <header className="ad-head">
        <h1>{t.admin.title}</h1>
        <p>
          {t.admin.administrator}: <strong>{user?.nickname || user?.name || t.admin.defaultAdmin}</strong>
        </p>
      </header>
      {message && <div className="success-message">{message}</div>}
      {error && <div className="error-message">{error}</div>}
      <div className="admin-dashboard-grid">
        <Link to="/admin/registrations" className="admin-dashboard-card admin-card-highlight">
          <div className="admin-card-top">
            <div className="admin-card-icon"><AdminIcon name="euro" /></div>
            <span>{t.admin.registrationsKicker}</span>
          </div>
          <h2>{t.admin.registrationsTitle}</h2>
          <p>{t.admin.registrationsText}</p>
          <strong>{t.admin.enter}</strong>
        </Link>
        <Link to="/admin/players" className="admin-dashboard-card">
          <div className="admin-card-top">
            <div className="admin-card-icon"><AdminIcon name="users" /></div>
            <span>{t.admin.playersKicker}</span>
          </div>
          <h2>{t.admin.playersTitle}</h2>
          <p>{t.admin.playersText}</p>
          <strong>{t.admin.enter}</strong>
        </Link>
        <Link to="/admin/open-matches" className="admin-dashboard-card">
          <div className="admin-card-top">
            <div className="admin-card-icon"><AdminIcon name="calendar" /></div>
            <span>{t.admin.openMatchesKicker}</span>
          </div>
          <h2>{t.admin.openMatchesTitle}</h2>
          <p>{t.admin.openMatchesText}</p>
          <strong>{t.admin.enter}</strong>
        </Link>
        <Link to="/admin/matches" className="admin-dashboard-card">
          <div className="admin-card-top">
            <div className="admin-card-icon"><AdminIcon name="ball" /></div>
            <span>{t.admin.resultsKicker}</span>
          </div>
          <h2>{t.admin.resultsTitle}</h2>
          <p>{t.admin.resultsText}</p>
          <strong>{t.admin.enter}</strong>
        </Link>
        <Link to="/admin/rules" className="admin-dashboard-card">
          <div className="admin-card-top">
            <div className="admin-card-icon"><AdminIcon name="list" /></div>
            <span>{t.admin.rulesKicker}</span>
          </div>
          <h2>{t.admin.rulesTitle}</h2>
          <p>{t.admin.rulesText}</p>
          <strong>{t.admin.enter}</strong>
        </Link>
      </div>
      <div className="admin-control-grid">
        <div className="admin-season-card">
          <div className="admin-season-content">
            <div className="admin-season-icon"><AdminIcon name="trophy" /></div>
            <div>
              <span className="section-kicker">{t.admin.seasonsKicker}</span>
              <h2>{t.admin.closeQuarterTitle}</h2>
              <p>{t.admin.closeQuarterText}</p>
            </div>
          </div>
          <form className="admin-season-form" onSubmit={closeSeason}>
            <label>{t.admin.newSeasonName}</label>
            <input
              type="text"
              value={nextSeasonName}
              onChange={(event) => setNextSeasonName(event.target.value)}
              placeholder={t.admin.newSeasonPlaceholder}
            />
            {confirmingClose && <p className="admin-close-warning">{t.admin.closeSeasonWarning}</p>}
            <div className="admin-close-actions">
              {confirmingClose && (
                <button
                  type="button"
                  className="admin-close-cancel"
                  onClick={() => setConfirmingClose(false)}
                  disabled={closingSeason}
                >
                  {t.matches.cancel}
                </button>
              )}
              <button type="submit" disabled={closingSeason}>
                {closingSeason
                  ? t.admin.closing
                  : confirmingClose
                    ? t.admin.closeSeasonConfirmButton
                    : t.admin.closeSeason}
              </button>
            </div>
          </form>
        </div>
        <div className="admin-help-card">
          <span className="section-kicker">{t.admin.checklistKicker}</span>
          <h2>{t.admin.checklistTitle}</h2>
          <div className="admin-checklist">
            <p>{t.admin.checklist1}</p>
            <p>{t.admin.checklist2}</p>
            <p>{t.admin.checklist3}</p>
            <p>{t.admin.checklist4}</p>
            <p>{t.admin.checklist5}</p>
          </div>
        </div>
      </div>
    </section>
  );
};
