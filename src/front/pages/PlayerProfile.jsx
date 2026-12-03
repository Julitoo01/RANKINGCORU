import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { authFetch } from "../utils/authFetch";
import { translations } from "../i18n/translations";
import { getStoredProfile } from "../utils/profile";
import { MatchScoreCard } from "../components/MatchScoreCard";
import { SeasonSummary, SideStats, getLevelText } from "../components/SeasonSummary";

export const PlayerProfile = () => {
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const { playerId } = useParams();
  const navigate = useNavigate();
  const [language, setLanguage] = useState(localStorage.getItem("language") || "es");
  const t = translations[language] || translations.es;
  const myProfile = useMemo(() => getStoredProfile(), []);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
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
  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        setError("");
        setData(null);
        const response = await authFetch(`${backendUrl}/api/players/${playerId}`);
        if (!response) return;
        setData(response);
      } catch (error) {
        console.error(error);
        setError(error.message || t.playerProfile.loadError);
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [playerId]);
  if (myProfile && Number(myProfile.id) === Number(playerId)) {
    return <Navigate to="/profile" replace />;
  }

  const player = data?.player;
  const matches = data?.matches || [];
  const instagramHandle = player?.instagram?.replace(/^@/, "").trim();
  return (
    <section className="profile-page player-public-page">
      <button type="button" className="pp-back" onClick={() => navigate(-1)}>
        {"← "}
        {t.playerProfile.back}
      </button>
      {loading && <p className="rk-state">{t.playerProfile.loading}</p>}
      {!loading && error && (
        <div className="rk-state rk-empty">
          <strong>{t.playerProfile.notFound}</strong>
          <p>{error}</p>
          <Link to="/ranking" className="primary-button profile-info-action">
            {t.playerProfile.goRanking}
          </Link>
        </div>
      )}
      {!loading && player && (
        <>
          <div className="profile-hero">
            <div className="profile-main-info">
              <div>
                <div className="profile-avatar-large">
                  {player.profile_image ? (
                    <img src={player.profile_image} alt="" />
                  ) : (
                    player.nickname?.charAt(0)?.toUpperCase() || "J"
                  )}
                </div>
              </div>
              <div>
                <span className="profile-kicker">{t.playerProfile.kicker}</span>
                <h1>{player.nickname || t.ranking.defaultPlayer}</h1>
                {player.name &&
                  player.name.trim().toLowerCase() !==
                    (player.nickname || "").trim().toLowerCase() && <p>{player.name}</p>}
                <div className="profile-status-row">
                  {player.level && <span className="pp-tag">{getLevelText(t, player.level)}</span>}
                  {instagramHandle && (
                    <a
                      className="pp-tag pp-link"
                      href={`https://instagram.com/${encodeURIComponent(instagramHandle)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      @{instagramHandle}
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
          <section className="profile-matches" aria-labelledby="pp-matches-title">
            <div className="profile-matches-head">
              <div>
                <h2 id="pp-matches-title">{t.playerProfile.matchesTitle}</h2>
                {data.season?.name && <p className="profile-matches-season">{data.season.name}</p>}
              </div>
            </div>
            <SeasonSummary
              stats={player}
              rank={data.ranking}
              matches={matches}
              profileId={player.id}
              t={t}
            />
            <SideStats matches={matches} profileId={player.id} t={t} />
            {matches.length === 0 && (
              <div className="rk-state rk-empty">
                <strong>{t.playerProfile.noMatches}</strong>
              </div>
            )}
            {matches.length > 0 && (
              <div className="mt-list pf-list">
                {matches.map((match) => (
                  <MatchScoreCard
                    key={match.id}
                    match={match}
                    myProfileId={player.id}
                    t={t}
                    language={language}
                    levelLabel={getLevelText(t, match.level)}
                    variant="feature"
                  />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </section>
  );
};
