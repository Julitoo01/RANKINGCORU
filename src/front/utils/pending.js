import { authFetch } from "./authFetch";
import { zonedTimeToUtcMs, MATCH_TIMEZONE } from "./time";

const MATCH_DURATION_MS = 90 * 60 * 1e3;
export const getOpenMatchEndMs = (openMatch) => {
  if (!openMatch?.match_date || !openMatch?.match_time) return null;
  const datePart = String(openMatch.match_date).slice(0, 10);
  const timePart = String(openMatch.match_time).slice(0, 8);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart) || !/^\d{2}:\d{2}(?::\d{2})?$/.test(timePart)) {
    return null;
  }

  const startMs = zonedTimeToUtcMs(datePart, timePart, MATCH_TIMEZONE);
  return Number.isFinite(startMs) ? startMs + MATCH_DURATION_MS : null;
};

export const loadPending = async (backendUrl, profileId) => {
  const empty = { toValidate: [], submitted: [], toUpload: [] };
  if (!profileId) return empty;
  const [validation, openMatches] = await Promise.all([
    authFetch(`${backendUrl}/api/matches/pending-validation`).catch(() => null),
    authFetch(`${backendUrl}/api/open-matches`).catch(() => null),
  ]);
  const now = Date.now();
  const toUpload = Array.isArray(openMatches)
    ? openMatches.filter((openMatch) => {
        const joined = openMatch.players?.some(
          (item) => Number(item.player_profile_id) === Number(profileId),
        );
        const endMs = getOpenMatchEndMs(openMatch);
        return (
          openMatch.status === "closed" &&
          joined &&
          !openMatch.has_result &&
          !openMatch.result_match_id &&
          endMs !== null &&
          now >= endMs
        );
      })
    : [];
  return {
    toValidate: validation?.to_validate || [],
    submitted: validation?.submitted || [],
    toUpload,
  };
};

export const notifyPendingChanged = () => {
  window.dispatchEvent(new Event("pendingUpdated"));
};
