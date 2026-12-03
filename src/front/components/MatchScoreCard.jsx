import { Link } from "react-router-dom";

export const parseScore = (score) => {
  if (!score) return null;
  const sets = String(score)
    .trim()
    .split(/[\s,;/]+/)
    .filter(Boolean)
    .map((set) => {
      const match = set.match(/^(\d{1,2})\s*[-–]\s*(\d{1,2})(?:\(\d+\))?$/);
      return match ? { a: Number(match[1]), b: Number(match[2]) } : null;
    });
  if (sets.length === 0 || sets.some((set) => set === null)) return null;
  return sets;
};

export const getTeamOf = (match, profileId) => {
  if (!profileId) return null;
  const isMine = (player) => player && Number(player.id) === Number(profileId);
  if (match.team_a?.some(isMine)) return "A";
  if (match.team_b?.some(isMine)) return "B";
  return null;
};

export const MatchScoreCard = ({
  match,
  myProfileId,
  t,
  language,
  levelLabel,
  variant = "compact",
  showResult = true,
}) => {
  const sets = parseScore(match.score);
  const myTeam = getTeamOf(match, myProfileId);
  const iWon = myTeam && myTeam === match.winner_team;
  const formatDate = (date) => {
    if (!date) return "";
    const parsedDate = new Date(date);
    if (Number.isNaN(parsedDate.getTime())) return "";
    return parsedDate.toLocaleDateString(language === "es" ? "es-ES" : "en-GB", {
      day: "numeric",
      month: "short",
    });
  };

  const locale = language === "es" ? "es-ES" : "en-GB";
  const playedDate = match.played_at ? new Date(match.played_at) : null;
  const hasDate = !!playedDate && !Number.isNaN(playedDate.getTime());
  const isMine = (player) => !!myProfileId && !!player && Number(player.id) === Number(myProfileId);
  const renderTeamLine = (team) => {
    const players = (team === "A" ? match.team_a : match.team_b) || [];
    const won = match.winner_team === team;
    return (
      <div className={`mt-team ${won ? "won" : "lost"}`}>
        <span className="mt-check" aria-hidden="true">
          {won ? "✓" : ""}
        </span>
        <span className="mt-names">
          {players.filter(Boolean).map((player, index) => (
            <span key={player.id || index}>
              {index > 0 && <span className="mt-sep">{" / "}</span>}
              <span className={isMine(player) ? "mt-me" : ""}>
                {player.id && !isMine(player) ? (
                  <Link to={`/player/${player.id}`} className="mt-player-link">
                    {player.nickname || t.ranking.defaultPlayer}
                  </Link>
                ) : (
                  player.nickname ||
                  `${player.name || ""} ${player.last_name || ""}`.trim() ||
                  t.ranking.defaultPlayer
                )}
              </span>
            </span>
          ))}
          {won && (
            <span className="rk-visually-hidden">
              {" ("}
              {t.matches.winner})
            </span>
          )}
        </span>
        {sets ? (
          <span className="mt-sets">
            {sets.map((set, index) => {
              const games = team === "A" ? set.a : set.b;
              const other = team === "A" ? set.b : set.a;
              return (
                <span key={index} className={games > other ? "set-won" : ""}>
                  {games}
                </span>
              );
            })}
          </span>
        ) : (
          team === "A" && <span className="mt-raw-score">{match.score}</span>
        )}
      </div>
    );
  };

  if (variant === "feature") {
    return (
      <article className={`mt-card mt-feature ${myTeam ? (iWon ? "is-win" : "is-loss") : ""}`}>
        <div className="mt-date">
          {hasDate && (
            <>
              <strong>{playedDate.getDate()}</strong>
              <span>
                {playedDate.toLocaleDateString(locale, { month: "short" }).replace(".", "")}
              </span>
            </>
          )}
        </div>
        <div className="mt-feature-body">
          <div className="mt-meta">
            {myTeam && (
              <span className={`mt-result ${iWon ? "win" : "loss"}`}>
                {iWon ? t.matches.victory : t.matches.defeat}
              </span>
            )}
            <span className="mt-meta-text">
              {[levelLabel || match.level, match.club].filter(Boolean).join(" · ")}
            </span>
          </div>
          {renderTeamLine("A")}
          {renderTeamLine("B")}
        </div>
      </article>
    );
  }

  return (
    <article className={`mt-card ${myTeam ? (iWon ? "is-win" : "is-loss") : ""}`}>
      <div className="mt-meta">
        <span className="mt-meta-text">
          {[formatDate(match.played_at), levelLabel || match.level, match.club]
            .filter(Boolean)
            .join(" · ")}
        </span>
        {myTeam && showResult && (
          <span className={`mt-result ${iWon ? "win" : "loss"}`}>
            {iWon ? t.matches.victory : t.matches.defeat}
          </span>
        )}
      </div>
      {renderTeamLine("A")}
      {renderTeamLine("B")}
    </article>
  );
};
