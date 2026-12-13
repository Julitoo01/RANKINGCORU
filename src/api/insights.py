"""
IA para cada jugador:

- «Tu entrenador»: análisis con humor de tu temporada en el perfil (en qué lado
  ganas más, tu mejor compañero, el rival que se te atraganta y un consejo).
- «Tu temporada»: la tarjeta resumen para compartir (título, números y momentos).

Los datos se calculan aquí; el texto lo escribe Claude si hay ANTHROPIC_API_KEY.
Sin clave (o si la API falla) se usan frases con humor ya preparadas.
"""
import json
import random

from api.ai import ask_claude_json
from api.score import analyze_score

MIN_MATCHES_FOR_COACH = 3


# ---------- Cálculo ----------

def _sets(score):
    return analyze_score(score).get("sets") or []


def _bump(table, pid, name, won):
    row = table.setdefault(pid, {"name": name, "played": 0, "wins": 0, "losses": 0})
    row["played"] += 1
    row["wins" if won else "losses"] += 1


def player_stats(profile_id, matches, names):
    """Números de un jugador con los partidos confirmados dados (de una temporada)."""
    name_of = lambda pid: names.get(pid) or "Invitado"
    ordered = sorted(matches, key=lambda m: (m.played_at is None, m.played_at))

    stats = {
        "name": name_of(profile_id),
        "played": 0, "wins": 0, "losses": 0, "win_pct": 0,
        "games_for": 0, "games_against": 0,
        "sides": {"right": {"played": 0, "won": 0}, "backhand": {"played": 0, "won": 0}},
        "three_setters": {"won": 0, "lost": 0},
        "longest_streak": 0,
        "current_streak": None,
        "best_partner": None, "nemesis": None, "victim": None,
        "best_win": None, "worst_loss": None,
        "favorite_club": None,
    }
    partners, rivals, clubs = {}, {}, {}
    streak = 0
    results = []

    for m in ordered:
        team_a = [m.team_a_player_1_id, m.team_a_player_2_id]
        team_b = [m.team_b_player_1_id, m.team_b_player_2_id]
        if profile_id in team_a:
            team, mine, other = "A", team_a, team_b
        elif profile_id in team_b:
            team, mine, other = "B", team_b, team_a
        else:
            continue

        won = m.winner_team == team
        sets = _sets(m.score)
        g_mine = sum(s["a"] if team == "A" else s["b"] for s in sets)
        g_other = sum(s["b"] if team == "A" else s["a"] for s in sets)
        my_score = " ".join(
            f'{s["a"]}-{s["b"]}' if team == "A" else f'{s["b"]}-{s["a"]}' for s in sets
        ) or m.score

        stats["played"] += 1
        stats["wins" if won else "losses"] += 1
        stats["games_for"] += g_mine
        stats["games_against"] += g_other
        side = stats["sides"]["right" if mine.index(profile_id) == 0 else "backhand"]
        side["played"] += 1
        side["won"] += int(won)
        if len(sets) == 3:
            stats["three_setters"]["won" if won else "lost"] += 1

        streak = streak + 1 if won else 0
        stats["longest_streak"] = max(stats["longest_streak"], streak)
        results.append(won)

        partner = next((pid for pid in mine if pid != profile_id), None)
        if partner:
            _bump(partners, partner, name_of(partner), won)
        for pid in other:
            if pid:
                _bump(rivals, pid, name_of(pid), not won)  # wins = veces que él te ganó
        if m.club:
            clubs[m.club] = clubs.get(m.club, 0) + 1

        moment = {
            "score": my_score,
            "partner": name_of(partner) if partner else None,
            "rivals": [name_of(pid) for pid in other if pid],
            "margin": g_mine - g_other,
        }
        if won and (not stats["best_win"] or moment["margin"] > stats["best_win"]["margin"]):
            stats["best_win"] = moment
        if not won and (not stats["worst_loss"] or moment["margin"] < stats["worst_loss"]["margin"]):
            stats["worst_loss"] = moment

    if not stats["played"]:
        return stats

    stats["win_pct"] = round(stats["wins"] * 100 / stats["played"])
    for side in stats["sides"].values():
        side["win_pct"] = round(side["won"] * 100 / side["played"]) if side["played"] else None

    if results:
        last = results[-1]
        n = 0
        for r in reversed(results):
            if r != last:
                break
            n += 1
        stats["current_streak"] = {"type": "W" if last else "L", "n": n}

    good = [p for p in partners.values() if p["played"] >= 2]
    if good:
        best = max(good, key=lambda p: (p["wins"] / p["played"], p["wins"], p["played"]))
        if best["wins"]:
            stats["best_partner"] = best
    partner_name = stats["best_partner"]["name"] if stats["best_partner"] else None
    tough = [r for r in rivals.values()
             if r["played"] >= 2 and r["wins"] >= 2 and r["wins"] > r["losses"] and r["name"] != partner_name]
    if tough:
        stats["nemesis"] = max(tough, key=lambda r: (r["wins"], r["wins"] / r["played"]))
    easy = [r for r in rivals.values() if r["played"] >= 2 and r["losses"] >= 2 and r["losses"] > r["wins"]]
    if easy:
        victim = max(easy, key=lambda r: (r["losses"], r["losses"] / r["played"]))
        if not stats["nemesis"] or victim["name"] != stats["nemesis"]["name"]:
            stats["victim"] = victim
    if clubs:
        stats["favorite_club"] = max(clubs, key=clubs.get)
    return stats


def season_title(stats):
    """Título de la temporada. Se decide con reglas para que sea justo y no dependa de la IA."""
    played, pct = stats["played"], stats["win_pct"]
    right, back = stats["sides"]["right"], stats["sides"]["backhand"]
    tight = stats["three_setters"]

    if played >= 5 and pct >= 75:
        return {"key": "terminator", "title": "La Apisonadora", "why": f"{pct}% de victorias"}
    if stats["longest_streak"] >= 4:
        return {"key": "racha", "title": "Imparable", "why": f'{stats["longest_streak"]} victorias seguidas'}
    if tight["won"] >= 3 and tight["won"] > tight["lost"]:
        return {"key": "infarto", "title": "Especialista en infartos", "why": f'{tight["won"]} partidos ganados en el tercer set'}
    if back["played"] >= 3 and right["played"] >= 3 and (back["win_pct"] or 0) - (right["win_pct"] or 0) >= 25:
        return {"key": "reves", "title": "Rey del revés", "why": f'{back["win_pct"]}% de victorias jugando de revés'}
    if back["played"] >= 3 and right["played"] >= 3 and (right["win_pct"] or 0) - (back["win_pct"] or 0) >= 25:
        return {"key": "derecha", "title": "Dueño de la derecha", "why": f'{right["win_pct"]}% de victorias jugando de derecha'}
    if played >= 15:
        return {"key": "fijo", "title": "Vive en la pista", "why": f"{played} partidos esta temporada"}
    if played >= 4 and pct < 35:
        return {"key": "corazon", "title": "Corazón de león", "why": "nunca se rinde, aunque el marcador insista"}
    if pct >= 55:
        return {"key": "fiable", "title": "Valor seguro", "why": f"{pct}% de victorias"}
    return {"key": "fiel", "title": "Fiel a la pala", "why": f"{played} partidos y ni una excusa"}


# ---------- Textos ----------

RULES = """Reglas:
- Usa SOLO los datos del JSON. No inventes resultados, nombres ni cifras.
- Bromea sobre el juego, nunca sobre el físico, la edad, el género ni nada personal.
- Si algo le va mal, díselo con cariño: que se ría él el primero.
- Frases cortas, cada campo como mucho 30 palabras. Si un dato es null, sáltalo con una frase graciosa.
Responde SOLO con JSON válido, sin nada más."""

COACH_PROMPT = """Eres el entrenador con retranca de «Fuera de Pista», un ranking social de pádel en A Coruña.
Haz a {name} un análisis de su temporada, como un entrenador gallego que le quiere pero no le pasa una.
""" + RULES + """ Claves:
{{"titular": "...", "fuerte": "...", "mejorar": "...", "companero": "...", "rival": "...", "consejo": "..."}}
(«fuerte»: lo que mejor le va; «mejorar»: lo que peor, con cariño; «companero»: sobre su mejor pareja;
«rival»: sobre quien más le gana; «consejo»: uno práctico y gracioso para los próximos partidos).
"sides.right" es jugando de derecha y "sides.backhand" de revés.

Datos:
{data}"""

WRAPPED_PROMPT = """Eres el narrador de «Fuera de Pista», un ranking social de pádel en A Coruña.
Escribe el resumen de la temporada {season} de {name}{ongoing} para una tarjeta que va a compartir por WhatsApp.
Su título de la temporada es «{title}» ({why}): no lo cambies, explícalo con gracia.
""" + RULES + """ Claves:
{{"intro": "...", "titulo": "...", "momento": "...", "cierre": "..."}}
(«intro»: una frase sobre su temporada; «titulo»: por qué se ha ganado el título;
«momento»: su mejor partido o su mejor pareja; «cierre»: despedida con ganas de la siguiente temporada).

Datos:
{data}"""


def _pick(options, seed):
    return random.Random(seed).choice(options)


def _s(n, word):
    return f"{n} {word}{'' if n == 1 else 's'}"


def coach_fallback(stats, seed):
    right, back = stats["sides"]["right"], stats["sides"]["backhand"]
    name, pct = stats["name"], stats["win_pct"]

    sides = [(k, v) for k, v in (("derecha", right), ("revés", back)) if v["played"]]
    best_side = max(sides, key=lambda kv: (kv[1]["win_pct"], kv[1]["played"]))
    worst_side = min(sides, key=lambda kv: (kv[1]["win_pct"], -kv[1]["played"]))

    titular = _pick(
        [f"{name}, {pct}% de victorias: " + ("esto huele a ascenso" if pct >= 60 else "hay mimbres, falta cesto" if pct >= 40 else "lo importante es participar (¿no?)"),
         f"Informe del míster: {_s(stats['wins'], 'victoria')} y {_s(stats['losses'], 'derrota')}"], seed + "t")

    fuerte = (f"De {best_side[0]} eres otro: {best_side[1]['win_pct']}% de victorias en "
              f"{_s(best_side[1]['played'], 'partido')}. Ahí, ni el nordés te mueve.")
    if stats["three_setters"]["won"] >= 2:
        fuerte += f" Y en el tercer set, sangre fría: {_s(stats['three_setters']['won'], 'ganado')}."

    if len(sides) == 2 and worst_side[0] != best_side[0]:
        mejorar = (f"De {worst_side[0]} te cuesta más ({worst_side[1]['win_pct']}% de victorias). "
                   + _pick(["Nada que no arreglen unas bandejas a deshoras.",
                            "La pala no tiene la culpa, pero tampoco la descartamos."], seed + "m"))
    else:
        other = "revés" if best_side[0] == "derecha" else "derecha"
        mejorar = f"Solo has jugado de {best_side[0]}. Un día de {other} no te mata (creemos)."

    partner = stats["best_partner"]
    companero = (f"Con {partner['name']}: {partner['wins']} de {partner['played']} ganados. "
                 + _pick(["Eso ya no es pareja, es matrimonio.", "Pedid pista juntos y no hagáis preguntas."], seed + "c")
                 if partner else "Aún buscas pareja de baile. El ranking te las va cambiando: paciencia.")

    nem = stats["nemesis"]
    rival = (f"{nem['name']} te ha ganado {nem['wins']} de {nem['played']}. "
             + _pick(["Te tiene cogida la matrícula.", "La revancha se sirve fría, como la caña."], seed + "r")
             if nem else "Nadie te tiene tomada la medida todavía. Que siga así.")

    consejo = _pick(
        ["Calienta más de dos minutos. Las bolas también tienen sentimientos.",
         "Menos globos desesperados y más paciencia: el punto llega.",
         "Juega un partido más a la semana. Las estadísticas no mienten, pero se pueden convencer.",
         "Habla con tu pareja en pista. Un «mía» a tiempo vale más que un smash."], seed + "k")

    return {"titular": titular, "fuerte": fuerte, "mejorar": mejorar,
            "companero": companero, "rival": rival, "consejo": consejo}


def coach_text(stats, seed):
    content = ask_claude_json(
        COACH_PROMPT.format(name=stats["name"], data=json.dumps(stats, ensure_ascii=False)),
        {"titular", "fuerte", "mejorar", "companero", "rival", "consejo"},
        tag="entrenador",
    )
    if content:
        content["source"] = "ai"
        return content
    content = coach_fallback(stats, seed)
    content["source"] = "templates"
    return content


def wrapped_fallback(stats, title, season, seed, ongoing=False):
    name = stats["name"]
    record = f"{_s(stats['played'], 'partido')} y {_s(stats['wins'], 'victoria')}"
    intro = ((f"{name} lleva {record} en {season}, y lo que queda. " if ongoing
              else f"{name} cierra {season} con {record}. ")
             + _pick(["Temporada para enmarcar (o al menos para contar en la cena).",
                      "La pala ha trabajado más que un percebeiro en marea viva."], seed + "i"))
    titulo = f"«{title['title']}»: {title['why']}. " + _pick(
        ["Título oficial, con sello y todo.", "Lo dicen los números, no nosotros."], seed + "t")
    if stats["best_win"]:
        w = stats["best_win"]
        con = f" con {w['partner']}" if w["partner"] else ""
        momento = f"El partidazo: {w['score']}{con} contra {' y '.join(w['rivals'])}. Todavía se oye en el vestuario."
    elif stats["best_partner"]:
        momento = f"El mejor equipo de la temporada: tú y {stats['best_partner']['name']}."
    else:
        momento = "El mejor momento está por llegar. Y lo vamos a ver."
    cierre = ("Y esto no ha acabado: quedan partidos y alguna revancha." if ongoing else
              _pick(["Nos vemos en la próxima temporada. Trae bolas nuevas.",
                     "Descansa, estira y vuelve con hambre."], seed + "c"))
    return {"intro": intro, "titulo": titulo, "momento": momento, "cierre": cierre}


def wrapped_text(stats, title, season, seed, ongoing=False):
    content = ask_claude_json(
        WRAPPED_PROMPT.format(name=stats["name"], season=season, title=title["title"],
                              ongoing=" (la temporada sigue en juego: habla de cómo va, no de cómo acabó)" if ongoing else "",
                              why=title["why"], data=json.dumps(stats, ensure_ascii=False)),
        {"intro", "titulo", "momento", "cierre"},
        tag="temporada",
    )
    if content:
        content["source"] = "ai"
        return content
    content = wrapped_fallback(stats, title, season, seed, ongoing)
    content["source"] = "templates"
    return content
