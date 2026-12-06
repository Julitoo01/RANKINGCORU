import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { authFetch } from "../utils/authFetch";
import { getMatchTimeRange, zonedTimeToUtcMs, MATCH_TIMEZONE } from "../utils/time";
import { translations } from "../i18n/translations";
import { getLevelText } from "../components/SeasonSummary";
import { notifyPendingChanged } from "../utils/pending";
import { SeasonRegistrationCard } from "../components/SeasonRegistrationCard";
import { EmptyState, Skeleton } from "../components/UiStates";

const MATCH_DURATION_MS = 90 * 60 * 1e3;
const LEAVE_LIMIT_MS = 24 * 60 * 60 * 1e3;
const todayInClubTz = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: MATCH_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const addDays = (dateStr, days) => {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
};

export const OpenMatches = () => {
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const [language, setLanguage] = useState(localStorage.getItem("language") || "es");
  const t = translations[language] || translations.es;
  const tp = t.openMatches;
  const [playerProfile, setPlayerProfile] = useState(null);
  const [isRegistered, setIsRegistered] = useState(null);
  const [openMatches, setOpenMatches] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  useEffect(() => {
    const updateTime = () => setCurrentTime(Date.now());
    const intervalId = window.setInterval(updateTime, 15e3);
    window.addEventListener("focus", updateTime);
    document.addEventListener("visibilitychange", updateTime);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", updateTime);
      document.removeEventListener("visibilitychange", updateTime);
    };
  }, []);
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
    if (!sheet) return void 0;
    const onKey = (event) => {
      if (event.key === "Escape" && actionLoadingId === null) setSheet(null);
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet, actionLoadingId]);
  const loadOpenMatches = async () => {
    const data = await authFetch(`${backendUrl}/api/open-matches`);
    setOpenMatches(Array.isArray(data) ? data : []);
  };

  const loadNotifications = async () => {
    try {
      const data = await authFetch(`${backendUrl}/api/notifications`);
      const safeData = Array.isArray(data) ? data : [];
      setNotifications(safeData);
      const newMatchNotifications = safeData.filter(
        (notification) => notification.notification_type === "open_match_created",
      );
      if (newMatchNotifications.length > 0) {
        await Promise.all(
          newMatchNotifications.map((notification) =>
            authFetch(`${backendUrl}/api/notifications/${notification.id}/read`, {
              method: "PUT",
            }),
          ),
        );
        window.dispatchEvent(new Event("notificationsUpdated"));
      }
    } catch (error) {
      console.error("Error cargando notificaciones:", error);
      setNotifications([]);
    }
  };

  const loadInitialData = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await authFetch(`${backendUrl}/api/profile`);
      const profile = data?.profile || null;
      setPlayerProfile(profile);
      if (profile?.status === "approved") {
        const registration = await authFetch(`${backendUrl}/api/registration`).catch(() => null);
        const registered = registration?.is_registered === true;
        setIsRegistered(registered);
        if (registered) {
          await Promise.all([loadOpenMatches(), loadNotifications()]);
        }
      }
    } catch (error) {
      console.error(error);
      setError(error.message || tp.loadError);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInitialData();
  }, []);
  const runAction = async () => {
    if (!sheet) return;
    const { match, action } = sheet;
    try {
      setActionLoadingId(match.id);
      setMessage("");
      setError("");
      const data =
        action === "join"
          ? await authFetch(`${backendUrl}/api/open-matches/${match.id}/join`, {
              method: "POST",
            })
          : await authFetch(`${backendUrl}/api/open-matches/${match.id}/leave`, {
              method: "DELETE",
            });
      if (action === "join") {
        setMessage(data?.open_match?.status === "closed" ? tp.joinCompleteSuccess : tp.joinSuccess);
      } else {
        setMessage(data?.msg || tp.leaveSuccess);
      }

      setSheet(null);
      window.dispatchEvent(new Event("notificationsUpdated"));
      notifyPendingChanged();
      await loadOpenMatches();
    } catch (error) {
      console.error(error);
      setError(error.message || (action === "join" ? tp.joinError : tp.leaveError));
      setSheet(null);
    } finally {
      setActionLoadingId(null);
    }
  };

  // Lista de espera de partidos completos (sin ventana de confirmación: se deshace fácil).
  const toggleWaitlist = async (openMatch) => {
    const inList = Boolean(openMatch.my_waitlist_position);
    try {
      setActionLoadingId(openMatch.id);
      setMessage("");
      setError("");
      const data = await authFetch(`${backendUrl}/api/open-matches/${openMatch.id}/waitlist`, {
        method: inList ? "DELETE" : "POST",
      });
      setMessage(data?.msg || (inList ? tp.waitlistLeft : tp.waitlistJoined));
      await loadOpenMatches();
    } catch (error) {
      console.error(error);
      setError(error.message || tp.waitlistError);
    } finally {
      setActionLoadingId(null);
    }
  };

  const getStartMs = (openMatch) => {
    const datePart = String(openMatch.match_date || "").slice(0, 10);
    const timePart = String(openMatch.match_time || "").slice(0, 8);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart) || !/^\d{2}:\d{2}(?::\d{2})?$/.test(timePart)) {
      return null;
    }

    const ms = zonedTimeToUtcMs(datePart, timePart, MATCH_TIMEZONE);
    return Number.isFinite(ms) ? ms : null;
  };

  const isJoined = (openMatch) => {
    return (
      !!playerProfile &&
      openMatch.players?.some((item) => Number(item.player_profile_id) === Number(playerProfile.id))
    );
  };

  const isNew = (openMatch) =>
    openMatch.status === "open" &&
    notifications.some(
      (notification) =>
        notification.notification_type === "open_match_created" &&
        Number(notification.open_match_id) === Number(openMatch.id),
    );
  const locale = language === "es" ? "es-ES" : "en-GB";
  const getDayLabel = (dateStr) => {
    const today = todayInClubTz();
    if (dateStr === today) return tp.today;
    if (dateStr === addDays(today, 1)) return tp.tomorrow;
    const [y, m, d] = dateStr.split("-").map(Number);
    const label = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    });

    return label.charAt(0).toUpperCase() + label.slice(1);
  };

  const getShortDate = (dateStr) => {
    const [y, m, d] = String(dateStr).slice(0, 10).split("-").map(Number);
    if (!y) return "";
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
  };

  const getCountdown = (openMatch) => {
    const startMs = getStartMs(openMatch);
    if (startMs === null) return "";
    const diff = startMs - currentTime;
    if (diff <= 0) return "";
    const hours = Math.floor(diff / 36e5);
    if (hours < 1) return tp.startsSoon;
    if (hours < 24) return tp.inHours.replace("{n}", hours);
    const days = Math.round(hours / 24);
    return days === 1 ? tp.inOneDay : tp.inDays.replace("{n}", days);
  };

  const canLeave = (openMatch) => {
    const startMs = getStartMs(openMatch);
    return startMs !== null && startMs - currentTime > LEAVE_LIMIT_MS;
  };

  const isFinished = (openMatch) => {
    const startMs = getStartMs(openMatch);
    return startMs !== null && currentTime >= startMs + MATCH_DURATION_MS;
  };

  const playerName = (player) => player?.nickname || player?.name || tp.player;
  const sorted = [...openMatches].sort((a, b) =>
    `${a.match_date} ${a.match_time}`.localeCompare(`${b.match_date} ${b.match_time}`),
  );
  // "Tus próximos partidos": solo los que aún no se han jugado. Los ya jugados sin
  // resultado se suben desde Partidos (aquí solo un aviso con enlace).
  const myMatches = sorted.filter(
    (match) =>
      isJoined(match) && !match.has_result && !match.result_match_id && !isFinished(match),
  );
  const toUpload = sorted.filter(
    (match) =>
      isJoined(match) &&
      match.status === "closed" &&
      !match.has_result &&
      !match.result_match_id &&
      isFinished(match),
  );

  // Avisos por email (para el mensaje cuando no hay partidos).
  const [emailOn, setEmailOn] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null")?.email_notifications !== false;
    } catch {
      return true;
    }
  });
  const [savingEmail, setSavingEmail] = useState(false);
  const enableEmail = async () => {
    try {
      setSavingEmail(true);
      const data = await authFetch(`${backendUrl}/api/profile`, {
        method: "PUT",
        body: JSON.stringify({ email_notifications: true }),
      });
      if (data?.user) localStorage.setItem("user", JSON.stringify(data.user));
      setEmailOn(true);
    } catch (error) {
      console.error(error);
      setError(error.message || tp.emailError);
    } finally {
      setSavingEmail(false);
    }
  };
  // Completos de tu nivel en los que no juegas y que aún no han empezado.
  const fullMatches = sorted.filter((match) => {
    const startMs = getStartMs(match);
    return (
      match.status === "closed" &&
      !isJoined(match) &&
      !match.has_result &&
      !match.result_match_id &&
      startMs !== null &&
      startMs > currentTime
    );
  });
  // Puedes salir con más de 24 h, o a cualquier hora antes de empezar si hay
  // alguien en la lista de espera que ocupe tu plaza.
  const canLeaveMatch = (match) => {
    if (canLeave(match)) return true;
    const startMs = getStartMs(match);
    return (
      match.status === "closed" &&
      (match.waitlist_count || 0) > 0 &&
      startMs !== null &&
      startMs > currentTime
    );
  };
  const available = sorted.filter((match) => {
    return (
      match.status === "open" &&
      !isJoined(match) &&
      (match.players_count ?? match.players?.length ?? 0) < (match.max_players ?? 4)
    );
  });

  const groupedAvailable = available.reduce((groups, match) => {
    const key = String(match.match_date).slice(0, 10);
    (groups[key] = groups[key] || []).push(match);
    return groups;
  }, {});
  const levelText = getLevelText(t, playerProfile?.level);
  // Mientras el partido está abierto, el servidor solo manda al propio jugador:
  // el resto de plazas ocupadas salen como huecos ocupados sin nombre.
  const renderSlots = (openMatch) => {
    const max = openMatch.max_players ?? 4;
    const players = openMatch.players || [];
    const count = openMatch.players_count ?? players.length;
    return (
      <div className="pl-slots" aria-label={`${count}/${max} ${tp.players}`}>
        {Array.from({ length: max }).map((_, index) => {
          const item = players[index];
          if (!item && index < count) {
            return (
              <span
                key={index}
                className="pl-slot taken"
                title={tp.hiddenPlayer}
                aria-hidden="true"
              >
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <circle cx="12" cy="8" r="4" fill="currentColor" />
                  <path d="M4 20c0-4.4 3.6-7 8-7s8 2.6 8 7" fill="currentColor" />
                </svg>
              </span>
            );
          }
          if (!item) {
            return (
              <span key={index} className="pl-slot empty" aria-hidden="true">
                +
              </span>
            );
          }

          const isMe = Number(item.player_profile_id) === Number(playerProfile?.id);
          const name = playerName(item.player);
          return (
            <Link
              key={index}
              to={isMe ? "/profile" : `/player/${item.player_profile_id}`}
              className={`pl-slot ${isMe ? "me" : ""}`}
              title={name}
            >
              {item.player?.profile_image ? (
                <img src={item.player.profile_image} alt="" />
              ) : (
                name.charAt(0).toUpperCase()
              )}
            </Link>
          );
        })}
      </div>
    );
  };

  const renderTime = (openMatch, showDate = false) => (
    <div className="pl-time">
      {showDate && <span className="pl-time-date">{getShortDate(openMatch.match_date)}</span>}
      <strong>{String(openMatch.match_time || "").slice(0, 5)}</strong>
      <span>{getMatchTimeRange(openMatch.match_time).split(" - ")[1] || ""}</span>
    </div>
  );
  const renderAvailableCard = (openMatch) => {
    const count = openMatch.players_count ?? openMatch.players?.length ?? 0;
    const max = openMatch.max_players ?? 4;
    const free = max - count;
    const names = (openMatch.players || []).map((item) => playerName(item.player));
    return (
      <article key={openMatch.id} className={`pl-card ${isNew(openMatch) ? "is-new" : ""}`}>
        {renderTime(openMatch)}
        <div className="pl-body">
          <div className="pl-title-row">
            <h3>{openMatch.club}</h3>
            {isNew(openMatch) && <span className="pl-new">{tp.new}</span>}
          </div>
          {openMatch.description && <p className="pl-desc">{openMatch.description}</p>}
          <div className="pl-slots-row">
            {renderSlots(openMatch)}
            <span className={`pl-free ${free === 1 ? "last" : ""}`}>
              {free === 1 ? tp.lastSpot : tp.spotsLeft.replace("{n}", free)}
            </span>
          </div>
          {openMatch.players_hidden ? (
            count > 0 && <p className="pl-names pl-hidden-note">{tp.playersHiddenNote}</p>
          ) : (
            names.length > 0 && <p className="pl-names">{names.join(" · ")}</p>
          )}
        </div>
        <button
          type="button"
          className="pl-join"
          onClick={() => setSheet({ match: openMatch, action: "join" })}
          disabled={actionLoadingId === openMatch.id}
        >
          {tp.join}
        </button>
      </article>
    );
  };

  const renderFullCard = (openMatch) => {
    const position = openMatch.my_waitlist_position;
    const count = openMatch.waitlist_count || 0;
    return (
      <article key={openMatch.id} className={`pl-card pl-full ${position ? "is-waiting" : ""}`}>
        {renderTime(openMatch, true)}
        <div className="pl-body">
          <div className="pl-title-row">
            <h3>{openMatch.club}</h3>
            <span className="pl-state full">{tp.complete}</span>
          </div>
          <p className="pl-waitlist-info">
            {position
              ? tp.waitlistPosition.replace("{n}", position)
              : count > 0
                ? tp.waitlistCount.replace("{n}", count)
                : tp.waitlistEmpty}
          </p>
        </div>
        <button
          type="button"
          className={position ? "pl-leave" : "pl-join pl-join-soft"}
          onClick={() => toggleWaitlist(openMatch)}
          disabled={actionLoadingId === openMatch.id}
        >
          {position ? tp.waitlistLeave : tp.waitlistJoin}
        </button>
      </article>
    );
  };

  const renderMyCard = (openMatch) => {
    const isClosed = openMatch.status === "closed";
    const finished = isFinished(openMatch);
    const count = openMatch.players_count ?? openMatch.players?.length ?? 0;
    const max = openMatch.max_players ?? 4;
    const countdown = getCountdown(openMatch);
    const teamText = (team) => (team || []).filter(Boolean).map(playerName).join(" / ");
    return (
      <article key={openMatch.id} className="pl-card pl-mine">
        {renderTime(openMatch, true)}
        <div className="pl-body">
          <div className="pl-title-row">
            <h3>{openMatch.club}</h3>
            <span className={`pl-state ${isClosed ? "full" : "waiting"}`}>
              {isClosed ? tp.complete : tp.waitingPlayers.replace("{n}", max - count)}
            </span>
          </div>
          {isClosed ? (
            <p className="pl-teams">
              <span>{teamText(openMatch.team_a)}</span>
              <em>{tp.vs}</em>
              <span>{teamText(openMatch.team_b)}</span>
            </p>
          ) : (
            <div className="pl-slots-row">{renderSlots(openMatch)}</div>
          )}
          {!finished && countdown && <p className="pl-countdown">{countdown}</p>}
        </div>
        <div className="pl-mine-actions">
          {isClosed && finished && (
            <Link to={`/upload-result?open_match_id=${openMatch.id}`} className="pl-join">
              {tp.uploadResult}
            </Link>
          )}
          {!finished && canLeaveMatch(openMatch) && (
            <button
              type="button"
              className="pl-leave"
              onClick={() => setSheet({ match: openMatch, action: "leave" })}
              disabled={actionLoadingId === openMatch.id}
            >
              {tp.leaveShort}
            </button>
          )}
          {!finished && !canLeaveMatch(openMatch) && (
            <span className="pl-hint">{tp.cantLeave}</span>
          )}
          {isClosed && !finished && (openMatch.waitlist_count || 0) > 0 && (
            <span className="pl-hint">
              {tp.waitlistCount.replace("{n}", openMatch.waitlist_count)}
            </span>
          )}
        </div>
      </article>
    );
  };

  const profileIsPending = playerProfile && playerProfile.status !== "approved";
  return (
    <section className="open-matches-page rk-page pl-page">
      <header className="rk-header">
        <div className="rk-title">
          <h1>{tp.kicker}</h1>
          {playerProfile?.status === "approved" && (
            <p>
              {tp.matchesOfLevel.replace("{level}", levelText)}
              {!loading && (
                <>
                  {" · "}
                  {available.length === 1
                    ? tp.oneAvailable
                    : tp.nAvailable.replace("{n}", available.length)}
                </>
              )}
            </p>
          )}
        </div>
      </header>
      {message && <div className="success-message">{message}</div>}
      {error && <div className="error-message">{error}</div>}
      {loading && <Skeleton variant="cards" count={3} label={tp.loading} />}
      {!loading && !playerProfile && (
        <div className="rk-state rk-empty">
          <strong>{tp.profileNotFoundTitle}</strong>
          <p>{tp.profileNotFoundText}</p>
          <Link to="/profile" className="pd-btn primary pl-state-btn">
            {tp.goToProfile}
          </Link>
        </div>
      )}
      {!loading && profileIsPending && (
        <div className="rk-state rk-empty">
          <strong>{tp.pendingTitle}</strong>
          <p>{tp.pendingText}</p>
          <Link to="/profile" className="pd-btn primary pl-state-btn">
            {tp.viewProfile}
          </Link>
        </div>
      )}
      {!loading && playerProfile?.status === "approved" && isRegistered === false && (
        <>
          <p className="pl-locked">{t.registration.playLocked}</p>
          <SeasonRegistrationCard
            t={t}
            language={language}
            compactWhenRegistered={false}
            onChange={(registrationData) => {
              if (registrationData?.is_registered) {
                setIsRegistered(true);
                loadOpenMatches();
                loadNotifications();
              }
            }}
          />
        </>
      )}
      {!loading && playerProfile?.status === "approved" && isRegistered === true && (
        <>
          {toUpload.length > 0 && (
            <Link to="/matches" className="pl-upload-banner">
              <span>
                <strong>
                  {toUpload.length === 1
                    ? tp.toUploadOne
                    : tp.toUploadMany.replace("{n}", toUpload.length)}
                </strong>
                <small>{tp.toUploadHint}</small>
              </span>
              <span aria-hidden="true">›</span>
            </Link>
          )}
          {myMatches.length > 0 && (
            <section className="pl-section" aria-labelledby="pl-mine-title">
              <h2 id="pl-mine-title">{tp.yourNextMatches}</h2>
              <div className="pl-list">{myMatches.map(renderMyCard)}</div>
            </section>
          )}
          <section className="pl-section" aria-labelledby="pl-available-title">
            <h2 id="pl-available-title">{tp.availableTitle}</h2>
            {available.length === 0 && (
              <EmptyState
                icon={emailOn ? "mail" : "calendar"}
                title={tp.noMatchesTitle}
                text={emailOn ? tp.noMatchesEmailOn : tp.noMatchesEmailOff}
              >
                {!emailOn && (
                  <button
                    type="button"
                    className="pd-btn primary"
                    onClick={enableEmail}
                    disabled={savingEmail}
                  >
                    {tp.enableEmail}
                  </button>
                )}
              </EmptyState>
            )}
            {Object.entries(groupedAvailable).map(([date, matches]) => (
              <div className="pl-day" key={date}>
                <h3 className="pl-day-title">{getDayLabel(date)}</h3>
                <div className="pl-list">{matches.map(renderAvailableCard)}</div>
              </div>
            ))}
          </section>
          {fullMatches.length > 0 && (
            <section className="pl-section" aria-labelledby="pl-full-title">
              <h2 id="pl-full-title">{tp.fullTitle}</h2>
              <p className="pl-section-help">{tp.fullHelp}</p>
              <div className="pl-list">{fullMatches.map(renderFullCard)}</div>
            </section>
          )}
        </>
      )}
      {sheet && (
        <div
          className="pl-sheet-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && actionLoadingId === null) {
              setSheet(null);
            }
          }}
        >
          <div
            className="pl-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pl-sheet-title"
          >
            <span className="pl-sheet-handle" aria-hidden="true" />
            <h2 id="pl-sheet-title">
              {sheet.action === "join" ? tp.sheetJoinTitle : tp.sheetLeaveTitle}
            </h2>
            <div className="pl-sheet-match">
              {renderTime(sheet.match, true)}
              <div className="pl-sheet-info">
                <strong>{sheet.match.club}</strong>
                <span>
                  {getLevelText(t, sheet.match.level)}
                  {" ·"} {sheet.match.players_count ?? sheet.match.players?.length ?? 0}/
                  {sheet.match.max_players ?? 4} {tp.players}
                </span>
              </div>
            </div>
            <p className="pl-sheet-note">
              {sheet.action === "join"
                ? tp.sheetJoinNote
                : sheet.match.status === "closed"
                  ? (sheet.match.waitlist_count || 0) > 0
                    ? tp.sheetLeaveWaitlistNote
                    : tp.sheetLeaveReopenNote
                  : tp.sheetLeaveNote}
            </p>
            <div className="pl-sheet-actions">
              <button
                type="button"
                className="pd-btn ghost"
                onClick={() => setSheet(null)}
                disabled={actionLoadingId !== null}
              >
                {tp.cancel}
              </button>
              <button
                type="button"
                className={`pd-btn ${sheet.action === "join" ? "primary" : "danger"}`}
                onClick={runAction}
                disabled={actionLoadingId !== null}
                autoFocus
              >
                {actionLoadingId !== null
                  ? sheet.action === "join"
                    ? tp.joining
                    : tp.leaving
                  : sheet.action === "join"
                    ? tp.confirmJoin
                    : tp.confirmLeave}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
