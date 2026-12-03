"""
Lectura del marcador de un partido de pádel.

Acepta sets separados por "/", espacios, comas o punto y coma:
    "6-3/6-4", "4-6 6-3 7-6", "7-6(5)/6-4", "6-3, 3-6, 10-8"

Gana la pareja que se lleva 2 sets (al mejor de 3). Es la misma regla que
usa el frontend en src/front/utils/score.js.
"""

import re

SET_RE = re.compile(r"^(\d{1,2})\s*[-–:]\s*(\d{1,2})(?:\s*\(\d{1,2}\))?$")

SCORE_ERRORS = {
    "empty": "Escribe el resultado del partido",
    "format": "No entiendo el resultado. Escríbelo así: 6-3/6-4 o 4-6/6-3/7-6",
    "tie": "Un set no puede terminar en empate",
    "sets": "El resultado debe tener 2 o 3 sets",
    "undecided": "Con 1 set para cada pareja falta el tercer set",
    "extra": "El partido ya estaba decidido en 2 sets: sobra el tercero",
}


def analyze_score(raw):
    """
    Devuelve un dict:
      - ok=True, winner ("A" o "B"), normalized ("6-3 6-4"), sets
      - ok=False, error (clave de SCORE_ERRORS)
    """
    text = str(raw or "").strip()

    if not text:
        return {"ok": False, "error": "empty"}

    # Primero se separa por "/", "," o ";"; si no hay, por espacios.
    if re.search(r"[/,;]", text):
        parts = re.split(r"[/,;]+", text)
    else:
        parts = re.split(r"\s+", text)

    parts = [part.strip() for part in parts if part.strip()]

    sets = []

    for part in parts:
        match = SET_RE.match(part)

        if not match:
            return {"ok": False, "error": "format"}

        a = int(match.group(1))
        b = int(match.group(2))

        if a == b:
            return {"ok": False, "error": "tie"}

        sets.append({"a": a, "b": b})

    if len(sets) < 2 or len(sets) > 3:
        return {"ok": False, "error": "sets", "sets": sets}

    sets_a = 0
    sets_b = 0

    for current_set in sets:
        # Si alguien ya tiene 2 sets, sobra cualquier set posterior.
        if sets_a == 2 or sets_b == 2:
            return {"ok": False, "error": "extra", "sets": sets}

        if current_set["a"] > current_set["b"]:
            sets_a += 1
        else:
            sets_b += 1

    if sets_a == sets_b:
        return {"ok": False, "error": "undecided", "sets": sets}

    return {
        "ok": True,
        "sets": sets,
        "sets_a": sets_a,
        "sets_b": sets_b,
        "winner": "A" if sets_a > sets_b else "B",
        "normalized": " ".join(f"{s['a']}-{s['b']}" for s in sets),
    }


def score_error_message(result):
    return SCORE_ERRORS.get(result.get("error"), SCORE_ERRORS["format"])
