import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { authFetch } from "../../utils/authFetch";
import { translations } from "../../i18n/translations";
import { formatEuros } from "../../components/SeasonRegistrationCard";
import { getLevelText } from "../../components/SeasonSummary";

const LEVEL_ORDER = ["Iniciación", "Bronce", "Plata", "Oro", "Diamante"];
const NO_LEVEL = "__none__";
const levelOf = (row) => (LEVEL_ORDER.includes(row.player?.level) ? row.player.level : NO_LEVEL);

const summarize = (list) => {
  const paid = list.filter((row) => row.status === "paid");
  return {
    players: list.length,
    paid: paid.length,
    pending: list.filter((row) => row.status === "pending").length,
    unregistered: list.filter((row) => row.status === "none").length,
    collected_cents: paid.reduce((sum, row) => sum + (row.registration?.amount_cents || 0), 0),
  };
};

export const AdminRegistrations = () => {
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const [language, setLanguage] = useState(localStorage.getItem("language") || "es");
  const t = translations[language] || translations.es;
  const ta = t.adminRegistrations;
  const tr = t.registration;
  const [seasons, setSeasons] = useState([]);
  const [seasonId, setSeasonId] = useState("");
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState("todo");
  const [level, setLevel] = useState("");
  const [search, setSearch] = useState("");
  const [methods, setMethods] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [confirmUndoId, setConfirmUndoId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const onLanguage = () => setLanguage(localStorage.getItem("language") || "es");
    window.addEventListener("languageChanged", onLanguage);
    return () => window.removeEventListener("languageChanged", onLanguage);
  }, []);
  const load = async (id = seasonId) => {
    try {
      setLoading(true);
      setError("");
      const query = id ? `?season_id=${id}` : "";
      const response = await authFetch(`${backendUrl}/api/admin/registrations${query}`);
      if (response) {
        setData(response);
        if (!id && response.season?.id) setSeasonId(String(response.season.id));
      }
    } catch (error) {
      console.error(error);
      setError(error.message || ta.loadError);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    authFetch(`${backendUrl}/api/seasons`)
      .then((list) => setSeasons(Array.isArray(list) ? list : []))
      .catch(() => setSeasons([]));
    load("");
  }, []);
  const update = async (profileId, body) => {
    try {
      setBusyId(profileId);
      setMessage("");
      setError("");
      const response = await authFetch(`${backendUrl}/api/admin/registrations/${profileId}`, {
        method: "PUT",
        body: JSON.stringify({ ...body, season_id: Number(seasonId) || void 0 }),
      });

      if (response) {
        setMessage(response.msg || "");
        setConfirmUndoId(null);
        await load(seasonId);
      }
    } catch (error) {
      console.error(error);
      setError(error.message || ta.updateError);
    } finally {
      setBusyId(null);
    }
  };

  const methodLabels = {
    card: tr.methodCard,
    bizum: tr.methodBizum,
    transfer: tr.methodTransfer,
    cash: tr.methodCash,
  };

  const formatDate = (iso) => {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString(language === "es" ? "es-ES" : "en-GB", {
      day: "numeric",
      month: "short",
    });
  };

  const allRows = data?.rows || [];
  const levelRows = useMemo(
    () => (level ? allRows.filter((row) => levelOf(row) === level) : allRows),
    [data, level],
  );
  const levelTabs = useMemo(() => {
    const present = [...LEVEL_ORDER, NO_LEVEL].filter((value) =>
      allRows.some((row) => levelOf(row) === value),
    );
    return present.map((value) => {
      const list = allRows.filter((row) => levelOf(row) === value);
      return {
        value,
        label: value === NO_LEVEL ? ta.noLevel : getLevelText(t, value),
        paid: list.filter((row) => row.status === "paid").length,
        total: list.length,
      };
    });
  }, [data, language]);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return levelRows.filter((row) => {
      if (filter !== "todo" && row.status !== filter) return false;
      if (!term) return true;
      const player = row.player || {};
      return [player.nickname, player.name, player.last_name, player.email]
        .filter(Boolean)
        .some((value) => value.toLowerCase().includes(term));
    });
  }, [levelRows, filter, search]);

  // Con «Todos los niveles» la lista sale separada por niveles para no mezclar jugadores.
  const groups = useMemo(() => {
    if (level) return [{ value: level, rows }];
    return [...LEVEL_ORDER, NO_LEVEL]
      .map((value) => ({ value, rows: rows.filter((row) => levelOf(row) === value) }))
      .filter((group) => group.rows.length > 0);
  }, [rows, level]);
  const totals = level ? summarize(levelRows) : data?.totals || {};
  const isClosedSeason = data?.season?.is_closed === true;
  const filters = [
    { value: "todo", label: ta.filterAll, count: totals.players },
    { value: "pending", label: ta.filterPending, count: totals.pending },
    { value: "none", label: ta.filterNone, count: totals.unregistered },
    { value: "paid", label: ta.filterPaid, count: totals.paid },
  ];
  return (
    <section className="admin-page rk-page ar-page">
      <Link to="/admin" className="pp-back">
        {"← "}
        {ta.backToAdmin}
      </Link>
      <header className="rk-header">
        <div className="rk-title">
          <h1>{ta.title}</h1>
          {data && (
            <p>
              {data.season?.name}
              {" · "}
              {ta.fee.replace("{price}", formatEuros(data.price_cents, language))}
              {isClosedSeason && <span className="rk-badge">{t.ranking.historical}</span>}
            </p>
          )}
        </div>
        {seasons.length > 1 && (
          <label className="rk-season">
            <span className="rk-visually-hidden">{t.ranking.viewSeason}</span>
            <select
              value={seasonId}
              onChange={(event) => {
                setSeasonId(event.target.value);
                load(event.target.value);
              }}
            >
              {seasons.map((season) => (
                <option key={season.id} value={season.id}>
                  {season.name}
                  {season.is_active ? ` · ${t.ranking.current}` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {data && (
        <div className="ar-stats">
          <div className="ar-stat">
            <span>{ta.statPaid}</span>
            <strong>
              {totals.paid}
              <small>/{totals.players}</small>
            </strong>
            <span className="ar-meter" aria-hidden="true">
              <span
                style={{ width: `${totals.players ? (totals.paid / totals.players) * 100 : 0}%` }}
              />
            </span>
          </div>
          <div className="ar-stat warn">
            <span>{ta.statPending}</span>
            <strong>{totals.pending}</strong>
          </div>
          <div className="ar-stat">
            <span>{ta.statNone}</span>
            <strong>{totals.unregistered}</strong>
          </div>
          <div className="ar-stat money">
            <span>{ta.statCollected}</span>
            <strong>{formatEuros(totals.collected_cents, language)}</strong>
          </div>
        </div>
      )}
      {message && <div className="success-message">{message}</div>}
      {error && <div className="error-message">{error}</div>}
      {levelTabs.length > 1 && (
        <div className="rk-levels ar-levels" role="tablist" aria-label={ta.levelLabel}>
          <button
            type="button"
            role="tab"
            aria-selected={level === ""}
            className={`rk-chip ${level === "" ? "active" : ""}`}
            onClick={() => setLevel("")}
          >
            {ta.allLevels}
          </button>
          {levelTabs.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={level === item.value}
              className={`rk-chip ${level === item.value ? "active" : ""}`}
              onClick={() => setLevel(item.value)}
            >
              {item.label}
              <span className="ar-level-count">
                {item.paid}/{item.total}
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="ar-toolbar">
        <div className="rk-levels" role="tablist" aria-label={ta.filterLabel}>
          {filters.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={filter === item.value}
              className={`rk-chip ${filter === item.value ? "active" : ""}`}
              onClick={() => setFilter(item.value)}
            >
              {item.label}
              {item.count > 0 && <span className="mt-chip-count">{item.count}</span>}
            </button>
          ))}
        </div>
        <input
          type="search"
          className="ar-search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={ta.searchPlaceholder}
          aria-label={ta.searchPlaceholder}
        />
      </div>
      {loading && <p className="rk-state">{ta.loading}</p>}
      {!loading && rows.length === 0 && (
        <div className="rk-state rk-empty">
          <strong>{ta.empty}</strong>
        </div>
      )}
      {!loading &&
        groups.map((group) => {
          const groupSummary = summarize(group.rows);
          return (
            <div key={group.value} className="ar-group">
              <h2 className="ar-group-title">
                <span>{group.value === NO_LEVEL ? ta.noLevel : getLevelText(t, group.value)}</span>
                <small>
                  {ta.groupPaid
                    .replace("{paid}", groupSummary.paid)
                    .replace("{total}", groupSummary.players)}
                </small>
              </h2>
        <div className="ar-list">
          {group.rows.map((row) => {
            const player = row.player || {};
            const registration = row.registration;
            const busy = busyId === player.id;
            const chosenMethod = methods[player.id] || registration?.method || "bizum";
            return (
              <article key={player.id} className={`ar-row is-${row.status}`}>
                <div className="ar-player">
                  <span className="rk-avatar">
                    {player.profile_image ? (
                      <img src={player.profile_image} alt="" />
                    ) : (
                      (player.nickname || "J").charAt(0).toUpperCase()
                    )}
                  </span>
                  <span className="ar-name">
                    <strong>{player.nickname}</strong>
                    {/* El nivel ya sale en el título de cada grupo */}
                    <small>{`${player.name || ""} ${player.last_name || ""}`.trim()}</small>
                  </span>
                </div>
                <div className="ar-status">
                  {row.status === "paid" && (
                    <span className="ar-pill paid">
                      {ta.paid}
                      {registration?.method && ` · ${methodLabels[registration.method]}`}
                      {registration?.paid_at && ` · ${formatDate(registration.paid_at)}`}
                    </span>
                  )}
                  {row.status === "pending" && (
                    <span className="ar-pill pending">
                      {ta.pending}
                      {registration?.method && ` · ${methodLabels[registration.method]}`}
                    </span>
                  )}
                  {row.status === "none" && <span className="ar-pill none">{ta.none}</span>}
                </div>
                <div className="ar-actions">
                  {row.status !== "paid" && (
                    <>
                      <select
                        aria-label={ta.methodLabel}
                        value={chosenMethod}
                        onChange={(event) =>
                          setMethods((previous) => ({
                            ...previous,
                            [player.id]: event.target.value,
                          }))
                        }
                        disabled={busy}
                      >
                        {["bizum", "cash", "transfer", "card"].map((value) => (
                          <option key={value} value={value}>
                            {methodLabels[value]}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="pd-btn primary"
                        disabled={busy}
                        onClick={() => update(player.id, { status: "paid", method: chosenMethod })}
                      >
                        {busy ? ta.saving : ta.markPaid}
                      </button>
                    </>
                  )}
                  {row.status === "paid" &&
                    registration?.method !== "card" &&
                    (confirmUndoId === player.id ? (
                      <>
                        <button
                          type="button"
                          className="pd-btn danger"
                          disabled={busy}
                          onClick={() => update(player.id, { status: "none" })}
                        >
                          {ta.confirmUndo}
                        </button>
                        <button
                          type="button"
                          className="pd-btn ghost"
                          onClick={() => setConfirmUndoId(null)}
                          disabled={busy}
                        >
                          {t.matches.cancel}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="pd-btn ghost danger-text"
                        onClick={() => setConfirmUndoId(player.id)}
                        disabled={busy}
                      >
                        {ta.undo}
                      </button>
                    ))}
                </div>
              </article>
            );
          })}
        </div>
            </div>
          );
        })}
    </section>
  );
};
