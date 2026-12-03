const SET_RE = /^(\d{1,2})\s*[-–:]\s*(\d{1,2})(?:\s*\(\d{1,2}\))?$/;
export const analyzeScore = (raw) => {
  const text = String(raw || "").trim();
  if (!text) return { ok: false, error: "empty" };
  const parts = (/[/,;]/.test(text) ? text.split(/[/,;]+/) : text.split(/\s+/))
    .map((part) => part.trim())
    .filter(Boolean);
  const sets = [];
  for (const part of parts) {
    const match = part.match(SET_RE);
    if (!match) return { ok: false, error: "format" };
    const a = Number(match[1]);
    const b = Number(match[2]);
    if (a === b) return { ok: false, error: "tie" };
    sets.push({ a, b });
  }

  if (sets.length < 2 || sets.length > 3) return { ok: false, error: "sets", sets };
  let setsA = 0;
  let setsB = 0;
  for (let index = 0; index < sets.length; index += 1) {
    if (setsA === 2 || setsB === 2) return { ok: false, error: "extra", sets };
    if (sets[index].a > sets[index].b) setsA += 1;
    else setsB += 1;
  }

  if (setsA === setsB) return { ok: false, error: "undecided", sets };
  return {
    ok: true,
    sets,
    setsA,
    setsB,
    winner: setsA > setsB ? "A" : "B",
    normalized: sets.map((set) => `${set.a}-${set.b}`).join(" "),
  };
};
