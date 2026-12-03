export const getMatchEndTime = (startTime, durationMinutes = 90) => {
  if (!startTime) return "-";
  const [hours, minutes] = startTime.split(":").map(Number);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) {
    return "-";
  }

  const date = new Date();
  date.setHours(hours);
  date.setMinutes(minutes + durationMinutes);
  date.setSeconds(0);
  date.setMilliseconds(0);
  return date.toTimeString().slice(0, 5);
};

export const MATCH_TIMEZONE = "Europe/Madrid";
export const zonedTimeToUtcMs = (datePart, timePart, timeZone = MATCH_TIMEZONE) => {
  const [y, m, d] = datePart.split("-").map(Number);
  const [hh, mm, ss = 0] = timePart.split(":").map(Number);
  const wallAsUtc = Date.UTC(y, m - 1, d, hh, mm, ss);
  const offsetAt = (utcMs) => {
    const parts = {};
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(utcMs))
      .forEach((part) => {
        parts[part.type] = part.value;
      });
    const asUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour) % 24,
      Number(parts.minute),
      Number(parts.second),
    );
    return asUtc - utcMs;
  };

  let utcMs = wallAsUtc - offsetAt(wallAsUtc);
  utcMs = wallAsUtc - offsetAt(utcMs);
  return utcMs;
};

export const getMatchTimeRange = (startTime, durationMinutes = 90) => {
  if (!startTime) return "-";
  const endTime = getMatchEndTime(startTime, durationMinutes);
  if (endTime === "-") return startTime;
  return `${startTime} - ${endTime}`;
};
