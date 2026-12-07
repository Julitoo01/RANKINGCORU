import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { authFetch } from "../utils/authFetch";
import { translations } from "../i18n/translations";
import { getStoredProfile } from "../utils/profile";
import { MatchScoreCard, getTeamOf } from "../components/MatchScoreCard";
import { loadPending, notifyPendingChanged } from "../utils/pending";
import { EmptyState, Skeleton } from "../components/UiStates";

export const Matches = () => {
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const [language, setLanguage] = useState(localStorage.getItem("language") || "es");
  const t = translations[language] || translations.es;
  const myProfile = useMemo(() => getStoredProfile(), []);
  const [matches, setMatches] = useState([]);
  const [seasons, setSeasons] = useState([]);
  const [selectedSeasonId, setSelectedSeasonId] = useState("");
  const [loading, setLoading] = useState(true);
  const [seasonsLoading, setSeasonsLoading] = useState(true);
  const [error, setError] = useState("");
  const [pending, setPending] = useState({ toValidate: [], submitted: [], toUpload: [] });
  const [busyId, setBusyId] = useState(null);
  const [confirmRejectId, setConfirmRejectId] = useState(null);
  const [actionMessage, setActionMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const canHavePending = myProfile?.status === "approved";
  const selectedSeason = seasons.find((season) => String(season.id) === String(selectedSeasonId));
  const levelTexts = {
    Iniciación: t.ranking.levelInitiation,
    Bronce: t.ranking.levelBronze,
    Plata: t.ranking.levelSilver,
    Oro: t.ranking.levelGold,
    Diamante: t.ranking.levelDiamond,
  };

  const loadSeasons = async () => {
    try {
      setSeasonsLoading(true);
      setError("");
      const data = await authFetch(`${backendUrl}/api/seasons`);
      if (!data) return;
      setSeasons(data);
      const activeSeason = data.find((season) => season.is_active);
      if (activeSeason && !selectedSeasonId) {
        setSelectedSeasonId(String(activeSeason.id));
      }
    } catch (error) {
      console.error(error);
      setError(error.message || t.matches.seasonsError);
    } finally {
      setSeasonsLoading(false);
    }
  };

  const loadMatches = async () => {
    try {
      setLoading(true);
      setError("");
      const params = new URLSearchParams();
      if (selectedSeasonId) {
        params.append("season_id", selectedSeasonId);
      }

      const queryString = params.toString();
      const url = queryString
        ? `${backendUrl}/api/matches?${queryString}`
        : `${backendUrl}/api/matches`;
      const data = await authFetch(url);
      if (!data) return;
      setMatches(data);
    } catch (error) {
      console.error(error);
      setError(error.message || t.matches.matchesError);
    } finally {
      setLoading(false);
    }
  };

  const refreshPending = async () => {
    if (!canHavePending) return;
    try {
      setPending(await loadPending(backendUrl, myProfile.id));
    } catch (error) {
      console.error(error);
    }
  };

  const handleValidation = async (matchId, action) => {
    try {
      setBusyId(matchId);
      setActionError("");
      setActionMessage("");
      const data = await authFetch(`${backendUrl}/api/matches/${matchId}/${action}`, {
        method: "POST",
      });

      if (!data) return;
      setActionMessage(data.msg || "");
      setConfirmRejectId(null);
      await Promise.all([refreshPending(), loadMatches()]);
      notifyPendingChanged();
    } catch (error) {
      console.error(error);
      setActionError(error.message || t.matches.actionError);
    } finally {
      setBusyId(null);
    }
  };

  useEffect(() => {
    loadSeasons();
    refreshPending();
  }, []);
  useEffect(() => {
    if (!seasonsLoading) {
      loadMatches();
    }
  }, [selectedSeasonId, seasonsLoading]);
  useEffect(() => {
    const handleLanguageChanged = () => {
      setLanguage(localStorage.getItem("language") || "es");
    };

    window.addEventListener("languageChanged", handleLanguageChanged);
    return () => {
      window.removeEventListener("languageChanged", handleLanguageChanged);
    };
  }, []);
  const getMyTeam = (match) => getTeamOf(match, myProfile?.id);
  const visibleMatches = myProfile ? matches.filter((match) => getMyTeam(match) !== null) : matches;
  const myStats = useMemo(() => {
    let wins = 0;
    let losses = 0;
    matches.forEach((match) => {
      const team = getMyTeam(match);
      if (!team) return;
      if (team === match.winner_team) wins += 1;
      else losses += 1;
    });

    return { wins, losses };
  }, [matches]);
  const getLevelLabel = (value) => levelTexts[value] || value;
  const formatOpenMatchDate = (openMatch) => {
    const [y, m, d] = String(openMatch.match_date || "")
      .slice(0, 10)
      .split("-")
      .map(Number);
    if (!y) return "";
    const date = new Date(Date.UTC(y, m - 1, d));
    const day = date.toLocaleDateString(language === "es" ? "es-ES" : "en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });

    return `${day} · ${String(openMatch.match_time || "").slice(0, 5)}`;
  };

  const hasPending =
    pending.toValidate.length > 0 || pending.toUpload.length > 0 || pending.submitted.length > 0;
  return (
    <section className="matches-page rk-page">
      <header className="rk-header">
        <div className="rk-title">
          <h1>{myProfile ? t.matches.myMatches : t.matches.title}</h1>
          <p>
            {selectedSeason?.name || t.matches.currentSeason}
            {selectedSeason?.is_closed && <span className="rk-badge">{t.matches.historical}</span>}
            {!loading && (
              <>
                {" · "}
                {visibleMatches.length} {t.matches.matchesShort}
                {myProfile && visibleMatches.length > 0 && (
                  <span className="mt-record">
                    <b className="pf-win">{myStats.wins}</b>
                    <b className="pf-dash">–</b>
                    <b className="pf-loss">{myStats.losses}</b>
                  </span>
                )}
              </>
            )}
          </p>
        </div>
        {seasons.length > 1 && (
          // Igual que en Ranking: enlace pequeño "Temporadas anteriores".
          <label
            className={`rk-season rk-season-link ${selectedSeason && !selectedSeason.is_active ? "is-past" : ""}`}
          >
            <span aria-hidden="true">
              {selectedSeason && !selectedSeason.is_active
                ? t.ranking.backToCurrent
                : t.ranking.pastSeasons}{" "}
              ▾
            </span>
            <select
              aria-label={t.matches.viewSeason}
              value={selectedSeasonId}
              onChange={(event) => setSelectedSeasonId(event.target.value)}
            >
              {seasons.map((season) => (
                <option key={season.id} value={season.id}>
                  {season.name}
                  {season.is_active ? ` · ${t.matches.current}` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {actionMessage && <div className="success-message">{actionMessage}</div>}
      {actionError && <div className="error-message">{actionError}</div>}
      {canHavePending && hasPending && (
        <section className="pd-section" aria-labelledby="pd-title">
          <h2 id="pd-title">{t.matches.pendingTitle}</h2>
          <div className="pd-list">
            {pending.toValidate.map((match) => {
              return (
                <div className="pd-card pd-validate" key={`v-${match.id}`}>
                  <div className="pd-head">
                    <span className="pd-tag validate">{t.matches.toValidateTag}</span>
                    <span className="pd-note">
                      {t.matches.uploadedBy.replace(
                        "{name}",
                        match.submitted_by_profile?.nickname || match.submitted_by || "-",
                      )}
                    </span>
                  </div>
                  <MatchScoreCard
                    match={match}
                    myProfileId={myProfile?.id}
                    t={t}
                    language={language}
                    levelLabel={getLevelLabel(match.level)}
                    showResult={false}
                  />
                  <p className="pd-help">{t.matches.validateHelp}</p>
                  <div className="pd-actions">
                    {confirmRejectId === match.id ? (
                      <>
                        <button
                          type="button"
                          className="pd-btn danger"
                          disabled={busyId === match.id}
                          onClick={() => handleValidation(match.id, "reject")}
                        >
                          {t.matches.confirmReject}
                        </button>
                        <button
                          type="button"
                          className="pd-btn ghost"
                          disabled={busyId === match.id}
                          onClick={() => setConfirmRejectId(null)}
                        >
                          {t.matches.cancel}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="pd-btn primary"
                          disabled={busyId === match.id}
                          onClick={() => handleValidation(match.id, "confirm")}
                        >
                          {busyId === match.id ? t.matches.saving : t.matches.accept}
                        </button>
                        <button
                          type="button"
                          className="pd-btn ghost danger-text"
                          disabled={busyId === match.id}
                          onClick={() => setConfirmRejectId(match.id)}
                        >
                          {t.matches.reject}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
            {pending.toUpload.map((openMatch) => (
              <div className="pd-card pd-upload" key={`u-${openMatch.id}`}>
                <div className="pd-head">
                  <span className="pd-tag upload">{t.matches.toUploadTag}</span>
                  <span className="pd-note">{formatOpenMatchDate(openMatch)}</span>
                </div>
                <p className="pd-title">
                  {[getLevelLabel(openMatch.level), openMatch.club].filter(Boolean).join(" · ")}
                </p>
                <p className="pd-players">
                  {[openMatch.team_a, openMatch.team_b]
                    .map((team) =>
                      (team || [])
                        .filter(Boolean)
                        .map((player) => player.nickname)
                        .join(" / "),
                    )
                    .filter(Boolean)
                    .join(` ${t.matches.vs} `)}
                </p>
                <div className="pd-actions">
                  <Link
                    to={`/upload-result?open_match_id=${openMatch.id}`}
                    className="pd-btn primary"
                  >
                    {t.matches.uploadResult}
                  </Link>
                </div>
              </div>
            ))}
            {pending.submitted.map((match) => (
              <div className="pd-card pd-waiting" key={`s-${match.id}`}>
                <div className="pd-head">
                  <span className="pd-tag waiting">{t.matches.waitingTag}</span>
                  <span className="pd-note">{t.matches.waitingRival}</span>
                </div>
                <MatchScoreCard
                  match={match}
                  myProfileId={myProfile?.id}
                  t={t}
                  language={language}
                  levelLabel={getLevelLabel(match.level)}
                  showResult={false}
                />
              </div>
            ))}
          </div>
        </section>
      )}
      {error && <div className="error-message">{error}</div>}
      {loading && <Skeleton variant="cards" count={3} label={t.matches.loading} />}
      {!loading && !error && visibleMatches.length === 0 && (
        <EmptyState
          icon="ball"
          title={
            !myProfile
              ? t.matches.emptyTitle
              : selectedSeason?.is_closed
                ? t.matches.emptyMineClosedTitle
                : t.matches.emptyMineTitle
          }
          text={
            myProfile && selectedSeason?.is_closed
              ? null
              : myProfile
                ? t.matches.emptyMineText
                : t.matches.emptyText
          }
        >
          {myProfile && !selectedSeason?.is_closed && (
            <Link to="/open-matches" className="pd-btn primary">
              {t.profile.play}
            </Link>
          )}
        </EmptyState>
      )}
      {!loading && !error && visibleMatches.length > 0 && canHavePending && hasPending && (
        <h2 className="pd-subtitle">{t.matches.playedTitle}</h2>
      )}
      {!loading && !error && visibleMatches.length > 0 && (
        <div className="mt-list">
          {visibleMatches.map((match) => (
            <MatchScoreCard
              key={match.id}
              match={match}
              myProfileId={myProfile?.id}
              t={t}
              language={language}
              levelLabel={getLevelLabel(match.level)}
            />
          ))}
        </div>
      )}
    </section>
  );
};
