import { Link } from "react-router-dom";

const LEVEL_KEYS = {
  Iniciación: "levelInitiation",
  Bronce: "levelBronze",
  Plata: "levelSilver",
  Oro: "levelGold",
  Diamante: "levelDiamond",
};

export const getLevelText = (t, value) =>
  (LEVEL_KEYS[value] && t.ranking[LEVEL_KEYS[value]]) || value;
export const getResultsNewestFirst = (matches, profileId) =>
  matches.map((match) => {
    const isPlayer = (player) => player && Number(player.id) === Number(profileId);
    const team = match.team_a?.some(isPlayer) ? "A" : "B";
    return team === match.winner_team;
  });
export const getSideStats = (matches, profileId) => {
  const sides = {
    right: { played: 0, won: 0 },
    backhand: { played: 0, won: 0 },
  };

  matches.forEach((match) => {
    const isPlayer = (player) => player && Number(player.id) === Number(profileId);
    let team = null;
    let index = -1;
    if (match.team_a?.some(isPlayer)) {
      team = "A";
      index = match.team_a.findIndex(isPlayer);
    } else if (match.team_b?.some(isPlayer)) {
      team = "B";
      index = match.team_b.findIndex(isPlayer);
    }

    if (!team) return;
    const side = index === 0 ? sides.right : sides.backhand;
    side.played += 1;
    if (team === match.winner_team) side.won += 1;
  });

  const total = sides.right.played + sides.backhand.played;
  const finish = (side) => ({
    ...side,
    share: total ? Math.round((side.played / total) * 100) : 0,
    winPct: side.played ? Math.round((side.won / side.played) * 100) : 0,
  });

  return { total, right: finish(sides.right), backhand: finish(sides.backhand) };
};

export const SideStats = ({ matches, profileId, t }) => {
  const stats = getSideStats(matches || [], profileId);
  if (!stats.total) return null;
  const rows = [
    { key: "right", label: t.profile.sideRight, data: stats.right },
    { key: "backhand", label: t.profile.sideBackhand, data: stats.backhand },
  ];
  return (
    <div className="pf-sides" aria-label={t.profile.sidesTitle}>
      <span className="pf-sides-title">{t.profile.sidesTitle}</span>
      {rows.map(({ key, label, data }) => (
        <div className="pf-side-row" key={key}>
          <div className="pf-side-top">
            <strong>{label}</strong>
            <span>
              {t.profile.sidePlayed.replace("{n}", data.played).replace("{pct}", data.share)}
            </span>
          </div>
          <div
            className="pf-side-bar"
            role="img"
            aria-label={`${label}: ${data.winPct}% ${t.profile.sideWonWord}`}
          >
            <span style={{ width: `${data.played ? data.winPct : 0}%` }} />
          </div>
          <span
            className={`pf-side-win ${data.played === 0 ? "is-empty" : data.winPct < 50 ? "is-low" : ""}`}
          >
            {data.played
              ? t.profile.sideWon.replace("{won}", data.won).replace("{pct}", data.winPct)
              : t.profile.sideNone}
          </span>
        </div>
      ))}
    </div>
  );
};

export const SeasonSummary = ({ stats, rank, matches, profileId, t }) => {
  const results = getResultsNewestFirst(matches || [], profileId);
  const lastResults = results.slice(0, 5).reverse();
  let streakText = "";
  if (results.length > 0) {
    const first = results[0];
    let count = 0;
    while (count < results.length && results[count] === first) count += 1;
    if (first) {
      streakText =
        count === 1 ? t.profile.streakWinOne : t.profile.streakWinMany.replace("{n}", count);
    } else {
      streakText =
        count === 1 ? t.profile.streakLossOne : t.profile.streakLossMany.replace("{n}", count);
    }
  }

  const played = stats?.matches_played ?? 0;
  const minMatches = stats?.min_matches_to_rank ?? 7;
  const isRanked = stats?.is_ranked ?? played >= minMatches;
  const missing = Math.max(0, minMatches - played);
  const pct = stats?.win_percentage ?? 0;
  const ringValue = isRanked ? pct : Math.round((played / minMatches) * 100);
  return (
    <div className={`pf-summary ${isRanked ? "" : "is-incomplete"}`}>
      <div
        className="pf-ring"
        style={{ "--pct": `${ringValue}` }}
        role="img"
        aria-label={
          isRanked
            ? `${pct}% ${t.profile.winRateShort}`
            : `${played}/${minMatches} ${t.profile.matchesWord}`
        }
      >
        <div>
          <strong>{isRanked ? `${pct}%` : `${played}/${minMatches}`}</strong>
          <span>{isRanked ? t.profile.winRateShort : t.profile.matchesWord}</span>
        </div>
      </div>
      <div className="pf-stats">
        <Link to="/ranking" className="pf-stat">
          <span>{t.profile.rankingLabel}</span>
          {isRanked ? (
            <>
              <strong>{rank?.position ? `#${rank.position}` : "–"}</strong>
              <small>
                {rank?.position
                  ? `${t.profile.of} ${rank.total} · ${getLevelText(t, rank.level)}`
                  : t.profile.notRankedYet}
              </small>
            </>
          ) : (
            <>
              <strong className="pf-incomplete">{t.profile.incomplete}</strong>
              <small>
                {missing === 1
                  ? t.profile.oneMatchLeft
                  : t.profile.matchesLeft.replace("{n}", missing)}
              </small>
            </>
          )}
        </Link>
        <div className="pf-stat">
          <span>{t.profile.recordLabel}</span>
          <strong>
            <em className="pf-win">{stats?.wins ?? 0}</em>
            <em className="pf-dash">–</em>
            <em className="pf-loss">{stats?.losses ?? 0}</em>
          </strong>
          <small>
            {stats?.matches_played ?? 0} {t.profile.playedLower}
          </small>
        </div>
        <div className="pf-stat">
          <span>{t.profile.formLabel}</span>
          <div className="pf-dots" aria-label={streakText}>
            {lastResults.length === 0 && <small>–</small>}
            {lastResults.map((won, index) => (
              <i
                key={index}
                className={won ? "win" : "loss"}
                title={won ? t.matches.victory : t.matches.defeat}
              >
                {won ? t.profile.winLetter : t.profile.lossLetter}
              </i>
            ))}
          </div>
          <small>{streakText || t.profile.noStreak}</small>
        </div>
      </div>
    </div>
  );
};
