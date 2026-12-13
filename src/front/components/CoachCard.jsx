import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { authFetch } from "../utils/authFetch";
import { Skeleton } from "./UiStates";

// «Tu entrenador»: análisis con humor de tu temporada (lo escribe la IA si está activada).
// Se vuelve a pedir cuando cambia tu número de partidos.
export const CoachCard = ({ t, matchesCount }) => {
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    authFetch(`${backendUrl}/api/me/coach`)
      .then((response) => alive && setData(response))
      .catch((err) => alive && setError(err.message || t.error))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [matchesCount]);

  const content = data?.content;
  const rows = content
    ? [
        { key: "fuerte", label: t.strong, tone: "good" },
        { key: "mejorar", label: t.improve, tone: "warn" },
        { key: "companero", label: t.partner, tone: "blue" },
        { key: "rival", label: t.rival, tone: "bad" },
      ].filter((row) => content[row.key])
    : [];

  return (
    <>
      <section className="co-card" aria-labelledby="co-title">
        <div className="co-head">
          <span className="co-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20">
              <path
                d="M4 11h7l3-3h4a2 2 0 0 1 0 4h-1a5 5 0 1 1-10 3M8 11V7m0 0h3"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <div>
            <h2 id="co-title">{t.title}</h2>
            <small>{t.subtitle}</small>
          </div>
        </div>

        {loading && <Skeleton variant="list" count={3} label={t.loading} />}
        {!loading && error && <p className="co-muted">{error}</p>}
        {!loading && data && !data.enough && (
          <p className="co-muted">
            {t.notEnough.replace("{n}", Math.max(1, (data.needed || 3) - (data.played || 0)))}
          </p>
        )}
        {!loading && content && (
          <>
            <p className="co-titular">{content.titular}</p>
            <ul className="co-list">
              {rows.map((row) => (
                <li key={row.key} className={`co-row is-${row.tone}`}>
                  <span>{row.label}</span>
                  <p>{content[row.key]}</p>
                </li>
              ))}
            </ul>
            {content.consejo && (
              <div className="co-tip">
                <strong>{t.tip}</strong>
                <p>{content.consejo}</p>
              </div>
            )}
          </>
        )}
      </section>

      <Link to="/temporada" className="cr-banner co-wrapped-link">
        <span className="cr-banner-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22">
            <path
              d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <span className="cr-banner-text">
          <strong>{t.wrappedLink}</strong>
          <small>{t.wrappedLinkHelp}</small>
        </span>
        <span aria-hidden="true">›</span>
      </Link>
    </>
  );
};
