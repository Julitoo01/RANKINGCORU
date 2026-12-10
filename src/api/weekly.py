"""
La Crónica de la semana: un informe con humor de cada nivel.

- Quién más puestos ha subido en el ranking («El cohete»).
- El MVP de la semana.
- El «Premio Botellín»: el que peor semana ha tenido (con cariño).
- Los resultados más destacados (la paliza y el partido más ajustado).

Los datos se calculan aquí; el texto lo escribe Claude si hay ANTHROPIC_API_KEY.
Sin clave (o si la API falla) se usan frases con humor ya preparadas.
"""
import json
import os
import random
import re
import urllib.request
from datetime import datetime, timedelta

from api.models import MIN_MATCHES_TO_RANK
from api.score import analyze_score

ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"
DEFAULT_MODEL = "claude-sonnet-5-5"


# ---------- Semana ----------

def last_week_bounds(now):
    """Lunes 00:00 a lunes 00:00 de la última semana completa (hora de A Coruña)."""
    today = now.date()
    this_monday = today - timedelta(days=today.weekday())
    start = this_monday - timedelta(days=7)
    return datetime.combine(start, datetime.min.time()), datetime.combine(this_monday, datetime.min.time())


# ---------- Cálculo ----------

def _games(score):
    """Juegos de cada pareja y si hubo tercer set o tie-break."""
    result = analyze_score(score)
    sets = result.get("sets") or []
    games_a = sum(s["a"] for s in sets)
    games_b = sum(s["b"] for s in sets)
    tight = len(sets) == 3 or any({s["a"], s["b"]} == {7, 6} for s in sets)
    return games_a, games_b, tight


def _winner_score(score, winner_team):
    """El marcador visto desde la pareja ganadora (6-4 3-6 6-3 en vez de 4-6 6-3 3-6)."""
    if winner_team != "B":
        return score
    sets = analyze_score(score).get("sets") or []
    return " ".join(f'{s["b"]}-{s["a"]}' for s in sets) or score


def _standings(matches, profile_ids):
    """Posición de cada jugador con los partidos dados (misma regla que el ranking)."""
    stats = {pid: {"played": 0, "wins": 0} for pid in profile_ids}
    for m in matches:
        teams = {
            "A": [m.team_a_player_1_id, m.team_a_player_2_id],
            "B": [m.team_b_player_1_id, m.team_b_player_2_id],
        }
        for team, ids in teams.items():
            for pid in ids:
                if pid in stats:
                    stats[pid]["played"] += 1
                    if m.winner_team == team:
                        stats[pid]["wins"] += 1

    def key(pid):
        s = stats[pid]
        if s["played"] >= MIN_MATCHES_TO_RANK:
            pct = round(s["wins"] / s["played"] * 100) if s["played"] else 0
            return (0, -pct, -s["wins"], -s["played"])
        return (1, -s["played"], -s["wins"], 0)

    ordered = sorted(profile_ids, key=key)
    return {pid: index for index, pid in enumerate(ordered, start=1)}


def compute_week(level, season_matches, profiles, start, end, names=None):
    """
    season_matches: partidos confirmados de la temporada y del nivel.
    profiles: {profile_id: nickname} de los jugadores inscritos del nivel.
    names: nicknames de cualquier jugador que salga en los partidos (también no inscritos).
    """
    all_names = {**(names or {}), **profiles}
    week = [m for m in season_matches if m.played_at and start <= m.played_at < end]
    before = [m for m in season_matches if m.played_at and m.played_at < start]
    after = [m for m in season_matches if m.played_at and m.played_at < end]

    ids = list(profiles.keys())
    pos_before = _standings(before, ids)
    pos_after = _standings(after, ids)

    players = {pid: {"name": profiles[pid], "played": 0, "wins": 0, "losses": 0, "diff": 0} for pid in ids}
    results = []

    for m in week:
        games_a, games_b, tight = _games(m.score)
        team_a = [m.team_a_player_1_id, m.team_a_player_2_id]
        team_b = [m.team_b_player_1_id, m.team_b_player_2_id]
        for team, mine, theirs, ids_team in (("A", games_a, games_b, team_a), ("B", games_b, games_a, team_b)):
            for pid in ids_team:
                if pid not in players:
                    continue
                p = players[pid]
                p["played"] += 1
                p["diff"] += mine - theirs
                if m.winner_team == team:
                    p["wins"] += 1
                else:
                    p["losses"] += 1

        name = lambda pid: all_names.get(pid, "Invitado")
        winners = team_a if m.winner_team == "A" else team_b
        losers = team_b if m.winner_team == "A" else team_a
        results.append({
            "winners": [name(pid) for pid in winners],
            "losers": [name(pid) for pid in losers],
            "score": _winner_score(m.score, m.winner_team),
            "club": m.club or "",
            "margin": abs(games_a - games_b),
            "tight": tight,
        })

    active = [p for p in players.values() if p["played"] > 0]

    mvp = None
    if active:
        best = max(active, key=lambda p: (p["wins"], p["wins"] / p["played"], p["diff"]))
        if best["wins"] > 0:
            mvp = {k: best[k] for k in ("name", "played", "wins", "losses", "diff")}

    # El cohete: el que más puestos sube (y que haya jugado). Si es el MVP y hay
    # otro que también ha subido, el premio es para el otro: más gente en la crónica.
    climbers = []
    for pid, p in players.items():
        gained = pos_before.get(pid, 0) - pos_after.get(pid, 0)
        if p["played"] and gained > 0:
            climbers.append({"name": p["name"], "gained": gained, "from": pos_before[pid], "to": pos_after[pid]})
    climbers.sort(key=lambda c: -c["gained"])
    others = [c for c in climbers if not mvp or c["name"] != mvp["name"]]
    rocket = (others or climbers or [None])[0]

    worst = None
    losers_only = [p for p in active if p["losses"] > 0 and (not mvp or p["name"] != mvp["name"])]
    if losers_only:
        bad = max(losers_only, key=lambda p: (p["losses"], -p["wins"], -p["diff"]))
        worst = {k: bad[k] for k in ("name", "played", "wins", "losses", "diff")}

    highlights = []
    if results:
        beating = max(results, key=lambda r: r["margin"])
        highlights.append({"kind": "paliza", **beating})
        tight = [r for r in results if r["tight"] and r is not beating]
        if tight:
            highlights.append({"kind": "ajustado", **min(tight, key=lambda r: r["margin"])})

    return {
        "level": level,
        "week_start": start.date().isoformat(),
        "week_end": (end - timedelta(days=1)).date().isoformat(),
        "matches": len(week),
        "players": len(active),
        "rocket": rocket,
        "mvp": mvp,
        "worst": worst,
        "highlights": highlights,
    }


# ---------- Texto con humor ----------

PROMPT = """Eres el cronista de «Fuera de Pista», un ranking social de pádel en A Coruña.
Escribe la crónica de la semana del nivel {level} con humor de vestuario: ingenioso, cercano,
con algún guiño gallego o coruñés si encaja. Reglas:
- Usa SOLO los datos del JSON. No inventes resultados, nombres ni cifras.
- Bromea sobre el juego, nunca sobre el físico, la edad, el género ni nada personal.
- Al del «Premio Botellín» (el que peor semana ha tenido) trátalo con cariño: que se ría él el primero.
- Frases cortas. Cada campo, como mucho 35 palabras. El titular, como mucho 10.
- Si un dato es null, escribe una frase graciosa sobre que nadie se lo ha ganado esta semana.
Responde SOLO con JSON válido, sin nada más, con estas claves:
{{"titular": "...", "cohete": "...", "mvp": "...", "botellin": "...", "resultados": ["...", "..."], "cierre": "..."}}
(«resultados»: una frase por cada elemento de "highlights", en el mismo orden. Los nombres y el
marcador ya se muestran al lado: no los repitas, solo el comentario gracioso).

Datos de la semana:
{data}"""


def _call_claude(stats):
    key = os.getenv("ANTHROPIC_API_KEY")
    if not key:
        return None
    body = json.dumps({
        "model": os.getenv("ANTHROPIC_MODEL") or DEFAULT_MODEL,
        "max_tokens": 900,
        "messages": [{"role": "user", "content": PROMPT.format(
            level=stats["level"], data=json.dumps(stats, ensure_ascii=False))}],
    }).encode()
    request = urllib.request.Request(ANTHROPIC_URL, data=body, method="POST", headers={
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
    })
    try:
        with urllib.request.urlopen(request, timeout=40) as response:
            data = json.loads(response.read().decode())
        text = "".join(part.get("text", "") for part in data.get("content", []))
        text = re.sub(r"^```(json)?|```$", "", text.strip(), flags=re.M).strip()
        content = json.loads(text)
        needed = {"titular", "cohete", "mvp", "botellin", "resultados", "cierre"}
        if not needed.issubset(content):
            return None
        return content
    except Exception as error:  # nunca debe romper la crónica
        print(f"[crónica] Claude no respondió bien, se usan las frases preparadas: {error}")
        return None


def _pick(options, seed):
    return random.Random(seed).choice(options)


def fallback_text(stats):
    """Frases con humor ya preparadas, por si no hay IA."""
    seed = f'{stats["level"]}-{stats["week_start"]}'
    r, mvp, worst = stats["rocket"], stats["mvp"], stats["worst"]

    if stats["matches"] == 0:
        return {
            "titular": _pick(["Semana en blanco: las palas, en el armario",
                              "Cero partidos. ¿Lluvia, resaca o miedo?"], seed),
            "cohete": "Nadie ha subido: para subir hay que jugar, compañeros.",
            "mvp": "El MVP de la semana es el sofá. Imbatible.",
            "botellin": "Sin partidos no hay Premio Botellín. Las cañas, esta semana, a cuenta de cada uno.",
            "resultados": [],
            "cierre": "La pista os echa de menos. Abrid un partido y que corra la bola.",
        }

    cohete = (f'{r["name"]} pega un salto de {r["gained"]} puesto{"s" if r["gained"] > 1 else ""} '
              f'(del {r["from"]}º al {r["to"]}º). Si sigue así, le pedimos el número de su preparador.'
              if r else "Nadie ha subido puestos. El ranking, más quieto que el Obelisco.")
    mvp_text = (f'{mvp["name"]}: {mvp["wins"]} victoria{"s" if mvp["wins"] > 1 else ""} '
                f'en {mvp["played"]} partido{"s" if mvp["played"] > 1 else ""}. '
                + _pick(["Esta semana jugaba con el viento a favor y la pala afinada.",
                         "Que alguien compruebe esa pala, que eso no es normal.",
                         "Ni el nordés le ha parado."], seed + "m")
                if mvp else "Desierto. Nadie se ha atrevido a ganar nada.")
    botellin = (f'{worst["name"]}: {worst["losses"]} derrota{"s" if worst["losses"] > 1 else ""} '
                f'esta semana. ' + _pick(["La caña de después, eso sí, la ganó con autoridad.",
                                          "Dice que la culpa fue del cristal. Le creemos.",
                                          "Próxima semana, remontada. O por lo menos merienda."], seed + "b")
                if worst else "Nadie ha perdido lo suficiente para ganárselo. Qué nivel.")
    lines = []
    for h in stats["highlights"]:
        if h["kind"] == "paliza":
            lines.append(_pick(["Hubo que llamar a los de Protección Civil.",
                                "Partido corto: dio tiempo a dos cañas antes de cenar."], seed + "p"))
        else:
            lines.append(_pick(["Se decidió por un pelo de la bola. Cardiólogos en alerta.",
                                "De esos que se cuentan en el vestuario durante semanas."], seed + "a"))
    return {
        "titular": _pick([f'{mvp["name"] if mvp else "Nadie"} manda en {stats["level"]}',
                          f'Semana movida en {stats["level"]}: {stats["matches"]} partidos'], seed + "t"),
        "cohete": cohete,
        "mvp": mvp_text,
        "botellin": botellin,
        "resultados": lines,
        "cierre": "Nos vemos la semana que viene. Hidrataos, que el botellín no cuenta.",
    }


def write_report_text(stats):
    """Texto de la crónica: Claude si se puede, si no las frases preparadas."""
    if stats["matches"] > 0:
        content = _call_claude(stats)
        if content:
            content["source"] = "ai"
            return content
    content = fallback_text(stats)
    content["source"] = "templates"
    return content
