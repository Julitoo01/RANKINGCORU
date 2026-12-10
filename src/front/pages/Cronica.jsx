import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { authFetch } from "../utils/authFetch";
import { Skeleton } from "../components/UiStates";
import { translations } from "../i18n/translations";
import { getStoredProfile } from "../utils/profile";

// La Crónica de la semana: MVP, el cohete, el Premio Botellín y los resultados, con humor.
const Icon = ({ name }) => {
  const paths = {
    rocket: "M12 3c3 2 5 6 5 10l-2 3H9l-2-3c0-4 2-8 5-10zM9 16l-2 4 3-1M15 16l2 4-3-1M12 9.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z",
    trophy: "M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6",
    bottle: "M10 3h4v4c0 2 2 3 2 5v8a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-8c0-2 2-3 2-5zM8 13h8",
    flame: "M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-6 1 1 2 2 2 3 0-2 0-5 1-7z",
  };
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d={paths[name]}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

const formatDay = (iso, language) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString(language === "en" ? "en-GB" : "es-ES", {
    day: "numeric",
    month: "short",
  });

export const Cronica = () => {
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const language = localStorage.getItem("language") || "es";
  const t = (translations[language] || translations.es).cronica;
  const myProfile = useMemo(() => getStoredProfile(), []);

  const [level, setLevel] = useState(myProfile?.level || "");
  const [levels, setLevels] = useState([]);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        setLoading(true);
        setError("");
        const query = level ? `?level=${encodeURIComponent(level)}` : "";
        const data = await authFetch(`${backendUrl}/api/weekly-report${query}`);
        if (!alive || !data) return;
        setReport(data.report);
        setLevels(data.levels || []);
        if (!level && data.report?.level) setLevel(data.report.level);
      } catch (err) {
        if (alive) setError(err.message || t.error);
      } finally {
        if (alive) setLoading(false);
      }
    };
    load();
    return () => {
      alive = false;
    };
  }, [level]);

  const stats = report?.stats;
  const content = report?.content;

  const share = async () => {
    const text = `${t.shareIntro} ${content?.titular || ""}\n${window.location.origin}/cronica`;
    if (navigator.share) {
      try {
        await navigator.share({ title: t.title, text });
        return;
      } catch {
        /* cancelado: probamos WhatsApp */
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  };

  const awards = stats
    ? [
        {
          key: "rocket",
          icon: "rocket",
          label: t.rocket,
          name: stats.rocket?.name,
          chip: stats.rocket ? `+${stats.rocket.gained} · ${stats.rocket.from}º → ${stats.rocket.to}º` : null,
          text: content?.cohete,
        },
        {
          key: "mvp",
          icon: "trophy",
          label: t.mvp,
          name: stats.mvp?.name,
          chip: stats.mvp ? `${stats.mvp.wins}${t.winShort} · ${stats.mvp.losses}${t.lossShort}` : null,
          text: content?.mvp,
        },
        {
          key: "botellin",
          icon: "bottle",
          label: t.botellin,
          name: stats.worst?.name,
          chip: stats.worst ? `${stats.worst.wins}${t.winShort} · ${stats.worst.losses}${t.lossShort}` : null,
          text: content?.botellin,
        },
      ]
    : [];

  return (
    <section className="cr-page">
      <header className="cr-head">
        <span className="cr-kicker">
          {t.kicker}
          {stats && ` · ${formatDay(stats.week_start, language)} – ${formatDay(stats.week_end, language)}`}
        </span>
        {levels.length > 0 && (
          <label className="rk-season rk-season-link cr-level">
            <span aria-hidden="true">{level} ▾</span>
            <select aria-label={t.level} value={level} onChange={(event) => setLevel(event.target.value)}>
              {levels.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>

      {loading && <Skeleton variant="cards" count={3} label={t.loading} />}
      {!loading && error && <div className="error-message">{error}</div>}

      {!loading && report && (
        <>
          <div className="cr-front">
            <h1>{content?.titular}</h1>
            <p>
              {stats.matches > 0
                ? t.summary.replace("{m}", stats.matches).replace("{p}", stats.players)
                : t.noMatches}
            </p>
          </div>

          <div className="cr-awards">
            {awards.map((award) => (
              <article key={award.key} className={`cr-award cr-${award.key}`}>
                <div className="cr-award-top">
                  <span className="cr-icon">
                    <Icon name={award.icon} />
                  </span>
                  <span className="cr-label">{award.label}</span>
                </div>
                {award.name && (
                  <div className="cr-who">
                    <strong>{award.name}</strong>
                    {award.chip && <span className="cr-chip">{award.chip}</span>}
                  </div>
                )}
                <p>{award.text}</p>
              </article>
            ))}
          </div>

          {stats.highlights?.length > 0 && (
            <section className="cr-results" aria-labelledby="cr-results-title">
              <h2 id="cr-results-title">
                <Icon name="flame" /> {t.results}
              </h2>
              {stats.highlights.map((item, index) => (
                <div key={index} className="cr-result">
                  <div className="cr-result-top">
                    <span className="cr-tag">{item.kind === "paliza" ? t.beating : t.thriller}</span>
                    <strong className="cr-score">{item.score}</strong>
                  </div>
                  <p className="cr-teams">
                    <b>{item.winners.join(" y ")}</b> {t.beat} {item.losers.join(" y ")}
                  </p>
                  {content?.resultados?.[index] && <p className="cr-quip">{content.resultados[index]}</p>}
                </div>
              ))}
            </section>
          )}

          {content?.cierre && <p className="cr-close">{content.cierre}</p>}

          <div className="cr-actions">
            <button type="button" className="pd-btn primary" onClick={share}>
              {t.share}
            </button>
            <Link to="/ranking" className="pd-btn">
              {t.toRanking}
            </Link>
          </div>
          <p className="cr-note">{content?.source === "ai" ? t.byAi : t.byTemplates}</p>
        </>
      )}
    </section>
  );
};
