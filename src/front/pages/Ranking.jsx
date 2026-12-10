import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { authFetch } from "../utils/authFetch";
import { EmptyState, Skeleton } from "../components/UiStates";
import { translations } from "../i18n/translations";
import { getStoredProfile } from "../utils/profile";

const MIN_MATCHES_TO_RANK = 7;
const LEVEL_VALUES = ["Iniciación", "Bronce", "Plata", "Oro", "Diamante"];
export const Ranking = () => {
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const [language, setLanguage] = useState(localStorage.getItem("language") || "es");
  const t = translations[language] || translations.es;
  const myProfile = useMemo(() => getStoredProfile(), []);
  const [ranking, setRanking] = useState([]);
  const [seasons, setSeasons] = useState([]);
  const [selectedSeasonId, setSelectedSeasonId] = useState("");
  const [level, setLevel] = useState(
    LEVEL_VALUES.includes(myProfile?.level) ? myProfile.level : "",
  );
  const [loading, setLoading] = useState(true);
  const [seasonsLoading, setSeasonsLoading] = useState(true);
  const [error, setError] = useState("");
  const myRowRef = useRef(null);
  const [myRegistration, setMyRegistration] = useState(null);
  const levelsRef = useRef(null);
  const levels = [
    { value: "", label: t.ranking.all },
    { value: "Iniciación", label: t.ranking.levelInitiation },
    { value: "Bronce", label: t.ranking.levelBronze },
    { value: "Plata", label: t.ranking.levelSilver },
    { value: "Oro", label: t.ranking.levelGold },
    { value: "Diamante", label: t.ranking.levelDiamond },
  ];
  const selectedSeason = seasons.find((season) => String(season.id) === String(selectedSeasonId));
  const activeSeason = seasons.find((season) => season.is_active);
  const isHistoricalSeason = selectedSeason?.is_closed === true;
  const loadSeasons = async () => {
    try {
      setSeasonsLoading(true);
      setError("");
      const data = await authFetch(`${backendUrl}/api/seasons`);
      if (!data) return;
      setSeasons(data);
      const currentActiveSeason = data.find((season) => season.is_active);
      if (currentActiveSeason && !selectedSeasonId) {
        setSelectedSeasonId(String(currentActiveSeason.id));
      }
    } catch (error) {
      console.error(error);
      setError(error.message || t.ranking.seasonsError);
    } finally {
      setSeasonsLoading(false);
    }
  };

  const loadRanking = async () => {
    try {
      setLoading(true);
      setError("");
      const params = new URLSearchParams();
      if (level) params.append("level", level);
      if (selectedSeasonId) params.append("season_id", selectedSeasonId);
      const queryString = params.toString();
      const url = queryString
        ? `${backendUrl}/api/ranking?${queryString}`
        : `${backendUrl}/api/ranking`;
      const data = await authFetch(url);
      if (!data) return;
      setRanking(data);
    } catch (error) {
      console.error(error);
      setError(error.message || t.ranking.rankingError);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSeasons();
    if (myProfile?.status === "approved") {
      authFetch(`${backendUrl}/api/registration`)
        .then((data) => setMyRegistration(data || null))
        .catch(() => setMyRegistration(null));
    }
  }, []);
  useEffect(() => {
    if (!seasonsLoading) {
      loadRanking();
    }
  }, [level, selectedSeasonId, seasonsLoading]);
  useEffect(() => {
    const handleLanguageChanged = () => {
      setLanguage(localStorage.getItem("language") || "es");
    };

    window.addEventListener("languageChanged", handleLanguageChanged);
    return () => {
      window.removeEventListener("languageChanged", handleLanguageChanged);
    };
  }, []);
  useEffect(() => {
    const container = levelsRef.current;
    const active = container?.querySelector(".rk-chip.active");
    if (!container || !active) return;
    const left = active.offsetLeft - container.offsetLeft;
    const target = left - (container.clientWidth - active.offsetWidth) / 2;
    container.scrollTo({ left: Math.max(0, target), behavior: "smooth" });
  }, [level]);
  const getProfileId = (player) => (isHistoricalSeason ? player.profile_id : player.id);
  const getMinMatches = (player) => {
    return player?.min_matches_to_rank ?? MIN_MATCHES_TO_RANK;
  };

  const isRankedPlayer = (player) => {
    return player?.is_ranked ?? (player?.matches_played || 0) >= getMinMatches(player);
  };

  const ranked = ranking.filter(isRankedPlayer);
  const incomplete = ranking.filter((player) => !isRankedPlayer(player));
  const isMePlayer = (player) =>
    !!myProfile && Number(getProfileId(player)) === Number(myProfile.id);
  const myIndex = ranked.findIndex(isMePlayer);
  const meIncomplete = incomplete.find(isMePlayer) || null;
  const me = myIndex >= 0 ? ranked[myIndex] : meIncomplete;
  const getLevelLabel = (levelValue) => {
    return levels.find((item) => item.value === levelValue)?.label || levelValue;
  };

  const getMedal = (index) => ["🥇", "🥈", "🥉"][index] || null;
  const seasonName = selectedSeason?.name || activeSeason?.name || t.ranking.currentSeason;
  const renderPlayerCell = (player, isMe) => {
    return (
      <Link
        to={isMe ? "/profile" : `/player/${getProfileId(player)}`}
        className="rk-player rk-player-link"
      >
        <span className="rk-avatar">
          {player.profile_image ? (
            <img src={player.profile_image} alt="" />
          ) : (
            player.nickname?.charAt(0)?.toUpperCase() || "J"
          )}
        </span>
        <span className="rk-name">
          <strong>
            {player.nickname || t.ranking.defaultPlayer}
            {isMe && <em>{t.ranking.you}</em>}
          </strong>
          {!level && player.level && <small>{getLevelLabel(player.level)}</small>}
        </span>
      </Link>
    );
  };

  const scrollToMe = () => {
    myRowRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <section className="ranking-page rk-page">
      <header className="rk-header">
        <div className="rk-title">
          <h1>{t.ranking.title}</h1>
          <p>
            {seasonName}
            {isHistoricalSeason && <span className="rk-badge">{t.ranking.historical}</span>}
            {!loading && (
              <>
                {" · "}
                {ranking.length} {t.ranking.playersShort}
              </>
            )}
          </p>
        </div>
        {seasons.length > 1 && (
          // Enlace pequeño "Temporadas anteriores": casi nadie cambia de temporada.
          <label className={`rk-season rk-season-link ${isHistoricalSeason ? "is-past" : ""}`}>
            <span aria-hidden="true">
              {isHistoricalSeason ? t.ranking.backToCurrent : t.ranking.pastSeasons} ▾
            </span>
            <select
              aria-label={t.ranking.viewSeason}
              value={selectedSeasonId}
              onChange={(event) => setSelectedSeasonId(event.target.value)}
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
      {!isHistoricalSeason && (
        <Link to="/cronica" className="cr-banner">
          <span className="cr-banner-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22">
              <path
                d="M4 5h12v14H6a2 2 0 0 1-2-2zM16 9h4v8a2 2 0 0 1-2 2M7 9h6M7 13h6M7 16h4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="cr-banner-text">
            <strong>{t.cronica.bannerTitle}</strong>
            <small>{t.cronica.bannerText}</small>
          </span>
          <span aria-hidden="true">›</span>
        </Link>
      )}
      {myProfile?.level && LEVEL_VALUES.includes(myProfile.level) ? (
        // Jugador: su nivel directamente y el resto de niveles como opción. Sin "Todos":
        // los porcentajes de niveles distintos no se pueden comparar (el admin sí lo tiene).
        <div className="rk-levels rk-levels-mine" role="group" aria-label={t.ranking.viewLevel}>
          <button
            type="button"
            className={`rk-chip ${level === myProfile.level ? "active" : ""}`}
            aria-pressed={level === myProfile.level}
            onClick={() => setLevel(myProfile.level)}
          >
            {t.ranking.yourLevel} · {getLevelLabel(myProfile.level)}
          </button>
          <label
            className={`rk-chip rk-chip-select ${level && level !== myProfile.level ? "active" : ""}`}
          >
            <span aria-hidden="true">
              {level && level !== myProfile.level ? getLevelLabel(level) : t.ranking.otherLevel} ▾
            </span>
            <select
              aria-label={t.ranking.otherLevel}
              value={level && level !== myProfile.level ? level : ""}
              onChange={(event) => event.target.value && setLevel(event.target.value)}
            >
              <option value="" disabled>
                {t.ranking.otherLevel}
              </option>
              {levels
                .filter((item) => item.value && item.value !== myProfile.level)
                .map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
            </select>
          </label>
        </div>
      ) : (
      <div className="rk-levels" role="tablist" aria-label={t.ranking.viewLevel} ref={levelsRef}>
        {levels.map((item) => (
          <button
            key={item.value || "all"}
            type="button"
            role="tab"
            aria-selected={level === item.value}
            className={`rk-chip ${level === item.value ? "active" : ""}`}
            onClick={() => setLevel(item.value)}
          >
            {item.label}
            {item.value && item.value === myProfile?.level && (
              <span className="rk-chip-dot" aria-label={t.ranking.yourLevel} />
            )}
          </button>
        ))}
      </div>
      )}
      {error && <div className="error-message">{error}</div>}
      {myRegistration && !myRegistration.is_registered && !isHistoricalSeason && (
        <div className="sr-banner">
          <span>
            {t.registration.rankingBanner.replace("{season}", myRegistration.season?.name || "")}
          </span>
          <Link to="/profile" className="sr-btn primary">
            {t.registration.rankingBannerCta}
          </Link>
        </div>
      )}
      {me && !loading && myIndex >= 0 && (
        <button type="button" className="rk-me" onClick={scrollToMe}>
          <span className="rk-me-pos">#{myIndex + 1}</span>
          <span className="rk-me-text">
            <strong>{t.ranking.yourPosition}</strong>
            <span className="rk-me-stats">
              <span>
                {t.ranking.winsWord} {me.wins}
              </span>
              <span>
                {t.ranking.lossesWord} {me.losses}
              </span>
              <span>
                {t.ranking.playedWord} {me.matches_played}
              </span>
            </span>
          </span>
          <span className="rk-me-pct">{me.win_percentage}%</span>
        </button>
      )}
      {meIncomplete && !loading && (
        <button type="button" className="rk-me rk-me-incomplete" onClick={scrollToMe}>
          <span className="rk-me-pos">
            {meIncomplete.matches_played}/{getMinMatches(meIncomplete)}
          </span>
          <span className="rk-me-text">
            <strong>{t.ranking.youAreIncomplete}</strong>
            <span>
              {(() => {
                const left = getMinMatches(meIncomplete) - meIncomplete.matches_played;
                return left === 1
                  ? t.ranking.oneMatchLeft
                  : t.ranking.matchesLeft.replace("{n}", left);
              })()}
            </span>
          </span>
        </button>
      )}
      {loading && <Skeleton variant="list" count={7} label={t.ranking.loading} />}
      {!loading && !error && ranking.length === 0 && (
        <EmptyState
          icon="trophy"
          title={isHistoricalSeason ? t.ranking.emptyHistoricalTitle : t.ranking.emptyCurrentTitle}
          text={isHistoricalSeason ? t.ranking.emptyHistoricalText : t.ranking.emptyCurrentText}
        >
          {!isHistoricalSeason && myProfile?.level && (
            <Link to="/open-matches" className="pd-btn primary">
              {t.profile.play}
            </Link>
          )}
        </EmptyState>
      )}
      {!loading && !error && ranking.length > 0 && ranked.length === 0 && (
        <p className="rk-note">
          {t.ranking.noRankedText.replace("{n}", getMinMatches(ranking[0]))}
        </p>
      )}
      {!loading && !error && ranking.length > 0 && (
        <div className="rk-card">
          <table className="rk-table">
            <thead>
              <tr>
                <th className="rk-col-pos">#</th>
                <th>{t.ranking.player}</th>
                <th className="rk-col-num rk-hide-sm" title={t.ranking.playedWord}>
                  {t.ranking.matchesPlayedShort}
                </th>
                <th className="rk-col-num rk-hide-sm" title={t.ranking.winsWord}>
                  {t.ranking.winsShort}
                </th>
                <th className="rk-col-num rk-hide-sm" title={t.ranking.lossesWord}>
                  {t.ranking.lossesShort}
                </th>
                <th className="rk-col-pct">%</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((player, index) => {
                const isMe = index === myIndex;
                const medal = getMedal(index);
                return (
                  <tr
                    key={`${player.id}-${player.profile_id || index}`}
                    ref={isMe ? myRowRef : null}
                    className={isMe ? "rk-row-me" : ""}
                  >
                    <td className="rk-col-pos">
                      {medal ? (
                        <span className="rk-medal" aria-label={`${index + 1}`}>
                          {medal}
                        </span>
                      ) : (
                        index + 1
                      )}
                    </td>
                    <td>{renderPlayerCell(player, isMe)}</td>
                    <td className="rk-col-num rk-hide-sm">{player.matches_played}</td>
                    <td className="rk-col-num rk-hide-sm">{player.wins}</td>
                    <td className="rk-col-num rk-hide-sm">{player.losses}</td>
                    <td className="rk-col-pct">
                      <strong>{player.win_percentage}%</strong>
                      <small className="rk-show-sm">
                        {player.wins}–{player.losses}
                      </small>
                      <span className="rk-bar" aria-hidden="true">
                        <span style={{ width: `${player.win_percentage}%` }} />
                      </span>
                    </td>
                  </tr>
                );
              })}
              {incomplete.map((player, index) => {
                const isMe = isMePlayer(player);
                const min = getMinMatches(player);
                const played = player.matches_played || 0;
                return (
                  <tr
                    key={`inc-${player.id}-${player.profile_id || index}`}
                    ref={isMe ? myRowRef : null}
                    className={`rk-row-incomplete ${isMe ? "rk-row-me" : ""}`}
                  >
                    <td className="rk-col-pos">
                      <span className="rk-dash" aria-hidden="true">
                        –
                      </span>
                    </td>
                    <td>{renderPlayerCell(player, isMe)}</td>
                    <td className="rk-col-num rk-hide-sm">{played}</td>
                    <td className="rk-col-num rk-hide-sm">{player.wins}</td>
                    <td className="rk-col-num rk-hide-sm">{player.losses}</td>
                    <td className="rk-col-pct">
                      <span className="rk-inc-label">{t.ranking.incompleteShort}</span>
                      <small className="rk-inc-count">
                        {played}/{min}
                      </small>
                      <span className="rk-bar rk-bar-inc" aria-hidden="true">
                        <span style={{ width: `${Math.min(100, (played / min) * 100)}%` }} />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
