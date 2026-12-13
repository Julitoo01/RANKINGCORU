from flask import Blueprint, request, jsonify
from flask_jwt_extended import create_access_token, jwt_required as _jwt_required, get_jwt_identity
from werkzeug.security import generate_password_hash, check_password_hash
import os
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from sqlalchemy import or_
import re
import unicodedata

from api.models import (
    db,
    User,
    PlayerProfile,
    Match,
    Season,
    SeasonRankingSnapshot,
    Rules,
    OpenMatch,
    OpenMatchPlayer,
    OpenMatchWaitlist,
    PushSubscription,
    Notification,
    WeeklyReport,
    PlayerInsight,
    SeasonRegistration,
    MIN_MATCHES_TO_RANK,
    SEASON_PRICE_CENTS,
)
from api.score import analyze_score, score_error_message
from api.mailer import send_notification_email
from api.pusher import is_configured as push_is_configured, send_push
from api import payments

api = Blueprint("api", __name__)

# Los partidos se juegan en A Coruña: hora de España.
# Todas las fechas de OpenMatch se guardan como fecha y hora locales.
MATCH_TIMEZONE = ZoneInfo("Europe/Madrid")
MATCH_DURATION_MINUTES = 90


def get_scheduled_match_start(match_date, match_time):
    """Devuelve el inicio del partido con la hora de España."""
    return datetime.combine(match_date, match_time).replace(tzinfo=MATCH_TIMEZONE)


def get_scheduled_match_end(match_date, match_time):
    """Devuelve el fin de la reserva (90 minutos después del inicio)."""
    return get_scheduled_match_start(match_date, match_time) + timedelta(
        minutes=MATCH_DURATION_MINUTES
    )


def get_local_match_now():
    return datetime.now(MATCH_TIMEZONE)


def jwt_required(fn):
    """
    Compatibilidad entre Flask-JWT-Extended v3 y v4.

    Permite usar siempre:
        @jwt_required

    Evita errores de endpoints repetidos tipo:
        api.wrapper
    """
    try:
        return _jwt_required()(fn)
    except TypeError:
        return _jwt_required(fn)


# =========================
# HELPERS
# =========================

def is_admin_user(user_id):
    user = User.query.get(user_id)
    return user and user.is_admin


def get_current_user():
    current_user_id = get_jwt_identity()
    return User.query.get(current_user_id)


def get_current_profile():
    user = get_current_user()

    if not user or not user.profile:
        return None

    return user.profile


def create_notification(user_id, title, message, notification_type, open_match_id=None):
    notification = Notification(
        user_id=user_id,
        title=title,
        message=message,
        notification_type=notification_type,
        open_match_id=open_match_id,
        is_read=False,
    )

    db.session.add(notification)

    # Algunos avisos también se mandan por email (si está configurado).
    send_notification_email(
        User.query.get(user_id), title, message, notification_type
    )

    # Y al móvil, si el jugador las ha activado.
    send_push(user_id, title, message, notification_type, open_match_id)

    return notification


def expire_old_open_matches():
    now = get_local_match_now()

    open_matches = OpenMatch.query.filter(
        OpenMatch.status == "open",
        OpenMatch.result_match_id.is_(None),
    ).all()

    expired_count = 0

    for open_match in open_matches:
        if not open_match.match_date or not open_match.match_time:
            continue

        match_datetime = get_scheduled_match_start(
            open_match.match_date, open_match.match_time
        )

        if match_datetime < now:
            open_match.status = "cancelled"
            expired_count += 1

    if expired_count > 0:
        db.session.commit()

    return expired_count


# Partidos que terminaron hace más de esto ya no reciben recordatorio
# (evita avisar de golpe de partidos antiguos la primera vez que se activa).
RESULT_REMINDER_MAX_AGE = timedelta(days=3)


def send_result_reminders():
    """
    Cuando termina la hora de un partido completo que aún no tiene resultado,
    avisa (en la web y por email) solo a los 4 jugadores de ese partido para
    que lo suban. Se envía una vez por partido.

    Se ejecuta sola al usar la web y, para que llegue a su hora aunque nadie
    entre, también con `flask send-result-reminders` o con
    POST /api/tasks/result-reminders (pensado para un cron cada 15 minutos).
    """
    now = get_local_match_now()

    candidates = OpenMatch.query.filter(
        OpenMatch.status == "closed",
        OpenMatch.result_match_id.is_(None),
        OpenMatch.result_reminder_sent_at.is_(None),
        OpenMatch.match_date <= now.date(),
    ).all()

    sent = 0

    for open_match in candidates:
        if not open_match.match_date or not open_match.match_time:
            continue

        match_end = get_scheduled_match_end(open_match.match_date, open_match.match_time)

        if match_end > now:
            continue

        open_match.result_reminder_sent_at = datetime.utcnow()

        if now - match_end > RESULT_REMINDER_MAX_AGE:
            continue

        for item in open_match.players:
            player_profile = item.player_profile
            if not player_profile or not player_profile.user_id:
                continue
            create_notification(
                user_id=player_profile.user_id,
                title="¿Cómo quedó el partido?",
                message=(
                    f"Ya ha terminado vuestro partido en {open_match.club}. "
                    "Sube el resultado para que cuente en el ranking: "
                    "basta con que lo suba uno de los cuatro."
                ),
                notification_type="match_result_reminder",
                open_match_id=open_match.id,
            )
            sent += 1

    if candidates:
        db.session.commit()

    return sent


def run_background_checks():
    """Tareas ligeras que se hacen al usar la web (no hay un proceso aparte)."""
    try:
        expire_old_open_matches()
        send_result_reminders()
    except Exception as error:  # nunca debe romper la petición del usuario
        db.session.rollback()
        print(f"Error en las comprobaciones automáticas: {error}")


def ranking_sort_key(player):
    """
    Primero los clasificados (con al menos MIN_MATCHES_TO_RANK partidos),
    ordenados por % de victorias, victorias y partidos.
    Después los incompletos, ordenados por partidos y victorias.
    """
    if player.is_ranked():
        return (0, -player.win_percentage(), -player.wins, -player.matches_played)

    return (1, -player.matches_played, -player.wins, 0)


def sort_ranking(players):
    return sorted(players, key=ranking_sort_key)


def get_ranking_sorted_players():
    players = PlayerProfile.query.filter_by(status="approved").all()
    return sort_ranking(players)


def get_profile_ranking_index(profile_id):
    sorted_players = get_ranking_sorted_players()

    for index, player in enumerate(sorted_players, start=1):
        if player.id == profile_id:
            return index

    return 999999


def assign_teams(open_match, players):
    """Parejas por ranking: 1º+3º contra 2º+4º. Devuelve los jugadores ordenados."""
    ranked_players = sorted(
        players,
        key=lambda player: get_profile_ranking_index(player.id),
    )

    if len(ranked_players) != 4:
        return None

    open_match.team_a_player_1_id = ranked_players[0].id
    open_match.team_a_player_2_id = ranked_players[2].id
    open_match.team_b_player_1_id = ranked_players[1].id
    open_match.team_b_player_2_id = ranked_players[3].id

    return ranked_players


def close_open_match_if_full(open_match):
    if open_match.status != "open":
        return False

    joined_players = [item.player_profile for item in open_match.players]

    if len(joined_players) < open_match.max_players:
        return False

    ranked_players = assign_teams(open_match, joined_players)

    if not ranked_players:
        return False

    open_match.status = "closed"
    open_match.closed_at = datetime.utcnow()

    for player in ranked_players:
        if player and player.user_id:
            create_notification(
                user_id=player.user_id,
                title="Partido completo",
                message=(
                    f"El partido en {open_match.club} ya está completo. "
                    f"Sois {len(ranked_players)}/{open_match.max_players} jugadores. "
                    f"Las parejas se han creado automáticamente."
                ),
                notification_type="open_match_closed",
                open_match_id=open_match.id,
            )

    return True


def get_match_validation_team_ids(match):
    team_a_ids = [
        match.team_a_player_1_id,
        match.team_a_player_2_id,
    ]

    team_b_ids = [
        match.team_b_player_1_id,
        match.team_b_player_2_id,
    ]

    submitted_by_profile_id = match.submitted_by_profile_id

    if not submitted_by_profile_id and match.submitted_by and match.submitted_by.profile:
        submitted_by_profile_id = match.submitted_by.profile.id
        match.submitted_by_profile_id = submitted_by_profile_id

    if submitted_by_profile_id in team_a_ids:
        return team_b_ids

    if submitted_by_profile_id in team_b_ids:
        return team_a_ids

    return []


# Temporadas cuatrimestrales fijas: ene–abr, may–ago y sep–dic.
SEASON_PERIODS = [(1, 4), (5, 8), (9, 12)]
MONTHS_ES = [
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
]


def make_season_period(year, start_month, end_month):
    if end_month == 12:
        end_date = datetime(year, 12, 31, 23, 59, 59)
    else:
        end_date = datetime(year, end_month + 1, 1) - timedelta(seconds=1)

    return {
        "start": datetime(year, start_month, 1),
        "end": end_date,
        "name": f"{MONTHS_ES[start_month - 1]}–{MONTHS_ES[end_month - 1]} {year}",
    }


def season_period_for(date_value):
    for start_month, end_month in SEASON_PERIODS:
        if start_month <= date_value.month <= end_month:
            return make_season_period(date_value.year, start_month, end_month)


def season_period_after(start_date):
    if not start_date:
        return season_period_for(get_local_match_now())

    for index, (start_month, end_month) in enumerate(SEASON_PERIODS):
        if start_month == start_date.month:
            if index < len(SEASON_PERIODS) - 1:
                return make_season_period(start_date.year, *SEASON_PERIODS[index + 1])
            return make_season_period(start_date.year + 1, *SEASON_PERIODS[0])

    return season_period_for(get_local_match_now())


def get_or_create_active_season():
    active_season = Season.query.filter_by(is_active=True, is_closed=False).first()
    if active_season:
        return active_season
    period = season_period_for(get_local_match_now())
    season = Season(
        name=period["name"],
        start_date=period["start"],
        end_date=period["end"],
        price_cents=SEASON_PRICE_CENTS,
        is_active=True,
        is_closed=False,
    )

    db.session.add(season)
    db.session.commit()

    return season


def assign_old_matches_to_active_season():
    active_season = get_or_create_active_season()

    old_matches = Match.query.filter(Match.season_id.is_(None)).all()

    for match in old_matches:
        match.season_id = active_season.id

    db.session.commit()

    return active_season


REGISTRATION_REQUIRED_MSG = (
    "Para jugar esta temporada tienes que inscribirte. Hazlo desde tu perfil."
)
MANUAL_PAYMENT_INSTRUCTIONS = os.getenv(
    "MANUAL_PAYMENT_INSTRUCTIONS",
    "Haz un Bizum o una transferencia de 40 € con tu nickname en el concepto, "
    "o paga en el club. El admin confirmará tu inscripción en cuanto lo reciba.",
)
PAYMENT_METHODS = ["card", "bizum", "cash", "transfer"]


def get_registration(season_id, profile_id):
    return SeasonRegistration.query.filter_by(
        season_id=season_id, profile_id=profile_id
    ).first()


def get_paid_profile_ids(season_id):
    registrations = SeasonRegistration.query.filter_by(
        season_id=season_id, status="paid"
    ).all()
    return {registration.profile_id for registration in registrations}


def is_registered(profile, season):
    if not profile or not season:
        return False
    registration = get_registration(season.id, profile.id)
    return bool(registration and registration.status == "paid")


def mark_registration_paid(season, profile, method, amount_cents, marked_by_id=None):
    registration = get_registration(season.id, profile.id)

    if not registration:
        registration = SeasonRegistration(season_id=season.id, profile_id=profile.id)
        db.session.add(registration)

    if registration.status != "paid":
        registration.status = "paid"
        registration.method = method
        registration.amount_cents = amount_cents
        registration.paid_at = datetime.utcnow()
        registration.marked_paid_by_id = marked_by_id

        create_notification(
            user_id=profile.user_id,
            title="Inscripción confirmada",
            message=f"Ya estás inscrito en la temporada {season.name}. ¡A jugar!",
            notification_type="registration_paid",
        )

    return registration


def registration_payload(profile, season):
    registration = get_registration(season.id, profile.id) if profile else None

    return {
        "season": season.serialize(),
        "price_cents": season.price_cents,
        "registration": registration.serialize() if registration else None,
        "is_registered": bool(registration and registration.status == "paid"),
        "card_enabled": payments.card_enabled(),
        "manual_instructions": MANUAL_PAYMENT_INSTRUCTIONS,
    }


def recalculate_ranking_internal(season_id=None):
    if not season_id:
        active_season = assign_old_matches_to_active_season()
        season_id = active_season.id

    profiles = PlayerProfile.query.all()

    for profile in profiles:
        profile.matches_played = 0
        profile.wins = 0
        profile.losses = 0
        profile.points = 0

    matches = Match.query.filter_by(
        season_id=season_id,
        status="confirmed",
    ).all()

    for match in matches:
        team_a_profiles = [
            match.team_a_player_1,
            match.team_a_player_2,
        ]

        team_b_profiles = [
            match.team_b_player_1,
            match.team_b_player_2,
        ]

        if match.winner_team == "A":
            winners = team_a_profiles
            losers = team_b_profiles
        else:
            winners = team_b_profiles
            losers = team_a_profiles

        for player in winners:
            if player:
                player.matches_played += 1
                player.wins += 1
                player.points += 3

        for player in losers:
            if player:
                player.matches_played += 1
                player.losses += 1
                player.points += 1

    db.session.commit()


def reset_current_ranking_stats():
    profiles = PlayerProfile.query.all()

    for profile in profiles:
        profile.matches_played = 0
        profile.wins = 0
        profile.losses = 0
        profile.points = 0

    db.session.commit()


def create_season_snapshots(season):
    old_snapshots = SeasonRankingSnapshot.query.filter_by(
        season_id=season.id
    ).all()

    for snapshot in old_snapshots:
        db.session.delete(snapshot)

    db.session.flush()

    paid_ids = get_paid_profile_ids(season.id)
    players = sort_ranking(
        [
            player
            for player in PlayerProfile.query.filter_by(status="approved").all()
            if player.id in paid_ids
        ]
    )

    for index, player in enumerate(players, start=1):
        snapshot = SeasonRankingSnapshot(
            season_id=season.id,
            profile_id=player.id,
            final_position=index,
            nickname=player.user.nickname if player.user else "Jugador",
            name=player.user.name if player.user else "",
            last_name=player.user.last_name if player.user else "",
            level=player.level,
            player_position=player.position,
            matches_played=player.matches_played,
            wins=player.wins,
            losses=player.losses,
            points=player.points,
            win_percentage=player.win_percentage(),
        )

        db.session.add(snapshot)

    db.session.commit()


VALID_LEVELS = [
    "Iniciación",
    "Bronce",
    "Plata",
    "Oro",
    "Diamante",
    "No lo sé / quiero que me valoréis",
]
VALID_POSITIONS = ["Derecha", "Revés", "Ambas", "No lo sé"]


def is_nickname_taken(nickname, except_user_id=None):
    query = User.query.filter(db.func.lower(User.nickname) == nickname.lower())
    if except_user_id:
        query = query.filter(User.id != except_user_id)
    return query.first() is not None


def generate_nickname(name):
    """Crea un nickname a partir del nombre: "José Luis" -> "joseluis", "joseluis2"..."""
    base = unicodedata.normalize("NFKD", str(name or ""))
    base = "".join(char for char in base if not unicodedata.combining(char))
    base = re.sub(r"[^a-zA-Z0-9]+", "", base).lower()[:20] or "jugador"

    candidate = base
    counter = 2
    while is_nickname_taken(candidate):
        candidate = f"{base}{counter}"
        counter += 1
    return candidate


# =========================
# BASIC
# =========================

@api.route("/hello", methods=["GET"])
def handle_hello():
    return jsonify({"message": "Hello from Fuera de Pista"}), 200


# =========================
# AUTH
# =========================

@api.route("/register", methods=["POST"])
def register():
    data = request.get_json() or {}

    # El registro solo pide lo básico; el resto se completa en el perfil.
    required_fields = [
        "name",
        "email",
        "password",
        "phone",
    ]

    for field in required_fields:
        if not data.get(field):
            return jsonify({"msg": f"Falta el campo {field}"}), 400

    if data.get("terms_accepted") is not True:
        return jsonify(
            {"msg": "Debes aceptar los Términos y Condiciones para registrarte"}
        ), 400

    if data.get("privacy_accepted") is not True:
        return jsonify(
            {"msg": "Debes aceptar la Política de Privacidad para registrarte"}
        ), 400

    if len(str(data.get("password"))) < 8:
        return jsonify({"msg": "La contraseña debe tener al menos 8 caracteres"}), 400

    email = data.get("email").lower().strip()
    nickname = (data.get("nickname") or "").strip()

    existing_email = User.query.filter_by(email=email).first()
    if existing_email:
        return jsonify({"msg": "Ya existe un usuario con este email"}), 400

    if nickname:
        if is_nickname_taken(nickname):
            return jsonify(
                {"msg": "Este nickname ya está en uso. Elige otro."}
            ), 400
    else:
        nickname = generate_nickname(data.get("name"))

    now = datetime.utcnow()

    user = User(
        name=data.get("name").strip(),
        last_name=(data.get("last_name") or "").strip(),
        nickname=nickname,
        email=email,
        password_hash=generate_password_hash(data.get("password")),
        phone=data.get("phone").strip(),
        instagram=(data.get("instagram") or "").strip(),
        is_admin=is_admin_email(email),
        terms_accepted=True,
        terms_accepted_at=now,
        privacy_accepted=True,
        privacy_accepted_at=now,
    )

    db.session.add(user)
    db.session.flush()

    profile = PlayerProfile(
        user_id=user.id,
        level=data.get("level") or "",
        position=data.get("position") or "",
        status="pending",
        matches_played=0,
        wins=0,
        losses=0,
        points=0,
    )

    db.session.add(profile)
    db.session.commit()

    access_token = create_access_token(identity=str(user.id))

    return jsonify(
        {
            "msg": "Usuario registrado correctamente",
            "token": access_token,
            "user": user.serialize(),
        }
    ), 201


def is_admin_email(email):
    """Emails de ADMIN_EMAILS (separados por comas) son administradores."""
    admins = {
        item.strip().lower()
        for item in (os.getenv("ADMIN_EMAILS") or "").split(",")
        if item.strip()
    }
    return (email or "").strip().lower() in admins


@api.route("/login", methods=["POST"])
def login():
    data = request.get_json() or {}

    if not data.get("email") or not data.get("password"):
        return jsonify({"msg": "Email y contraseña son obligatorios"}), 400

    email = data.get("email").lower().strip()
    password = data.get("password")

    user = User.query.filter_by(email=email).first()

    if not user or not check_password_hash(user.password_hash, password):
        return jsonify({"msg": "Email o contraseña incorrectos"}), 401

    # Si su email está en ADMIN_EMAILS, pasa a ser administrador al entrar.
    if is_admin_email(user.email) and not user.is_admin:
        user.is_admin = True
        db.session.commit()

    access_token = create_access_token(identity=str(user.id))

    return jsonify(
        {
            "msg": "Login correcto",
            "token": access_token,
            "user": user.serialize(),
        }
    ), 200


# =========================
# PROFILE
# =========================

@api.route("/profile", methods=["GET"])
@jwt_required
def get_profile():
    run_background_checks()

    user = get_current_user()

    if not user:
        return jsonify({"msg": "Usuario no encontrado"}), 404

    return jsonify(user.serialize()), 200


@api.route("/profile", methods=["PUT"])
@jwt_required
def update_profile():
    user = get_current_user()
    if not user:
        return jsonify({"msg": "Usuario no encontrado"}), 404

    profile = user.profile
    data = request.get_json() or {}

    if "name" in data:
        name = (data.get("name") or "").strip()
        if not name:
            return jsonify({"msg": "El nombre no puede estar vacío"}), 400
        user.name = name

    if "last_name" in data:
        user.last_name = (data.get("last_name") or "").strip()

    if "nickname" in data:
        nickname = (data.get("nickname") or "").strip()
        if not nickname:
            return jsonify({"msg": "El nickname no puede estar vacío"}), 400
        if len(nickname) > 30:
            return jsonify(
                {"msg": "El nickname no puede tener más de 30 caracteres"}
            ), 400
        if is_nickname_taken(nickname, except_user_id=user.id):
            return jsonify({"msg": "Este nickname ya está en uso. Elige otro."}), 400
        user.nickname = nickname

    if "phone" in data:
        phone = (data.get("phone") or "").strip()
        if not phone:
            return jsonify({"msg": "El teléfono no puede estar vacío"}), 400
        user.phone = phone

    if "email_notifications" in data:
        user.email_notifications = bool(data.get("email_notifications"))

    if "instagram" in data:
        user.instagram = (data.get("instagram") or "").strip()

    # Posición y nivel: el jugador los elige una vez; después los cambia el admin.
    if profile and "position" in data:
        position = data.get("position") or ""
        if position != (profile.position or ""):
            if profile.position:
                return jsonify(
                    {"msg": "Tu posición la cambia el administrador. Escríbele si debe cambiar."}
                ), 403
            if position and position not in VALID_POSITIONS:
                return jsonify({"msg": "Posición no válida"}), 400
            profile.position = position

    if profile and "level" in data:
        level = data.get("level") or ""
        if level != (profile.level or ""):
            if profile.status == "approved" and profile.level:
                return jsonify(
                    {"msg": "Tu nivel lo ajusta el administrador. Escríbele si crees que debe cambiar."}
                ), 403
            if level and level not in VALID_LEVELS:
                return jsonify({"msg": "Nivel no válido"}), 400
            profile.level = level

    db.session.commit()

    return jsonify(
        {
            "msg": "Perfil actualizado correctamente",
            "user": user.serialize(),
        }
    ), 200


@api.route("/profile/photo", methods=["PUT"])
@jwt_required
def update_profile_photo():
    user = get_current_user()

    if not user:
        return jsonify({"msg": "Usuario no encontrado"}), 404

    data = request.get_json() or {}
    profile_image = data.get("profile_image")

    if not profile_image:
        return jsonify({"msg": "No se ha enviado ninguna imagen"}), 400

    if not profile_image.startswith("data:image/"):
        return jsonify({"msg": "Formato de imagen no válido"}), 400

    if len(profile_image) > 1500000:
        return jsonify(
            {"msg": "La imagen es demasiado grande. Usa una imagen más ligera."}
        ), 400

    user.profile_image = profile_image

    db.session.commit()

    return jsonify(
        {
            "msg": "Foto de perfil actualizada correctamente",
            "user": user.serialize(),
        }
    ), 200


# =========================
# SEASONS / RANKING
# =========================

@api.route("/seasons", methods=["GET"])
@jwt_required
def get_seasons():
    assign_old_matches_to_active_season()

    seasons = Season.query.order_by(Season.created_at.desc()).all()

    return jsonify([season.serialize() for season in seasons]), 200


@api.route("/ranking", methods=["GET"])
@jwt_required
def get_ranking():
    assign_old_matches_to_active_season()

    level = request.args.get("level")
    season_id = request.args.get("season_id")

    if season_id:
        season = Season.query.get(season_id)

        if not season:
            return jsonify({"msg": "Temporada no encontrada"}), 404

        if season.is_closed:
            query = SeasonRankingSnapshot.query.filter_by(season_id=season.id)

            if level and level != "Todos":
                query = query.filter(SeasonRankingSnapshot.level == level)

            snapshots = query.order_by(
                SeasonRankingSnapshot.final_position.asc()
            ).all()

            return jsonify([snapshot.serialize() for snapshot in snapshots]), 200

        recalculate_ranking_internal(season.id)

        ranking_season = season
    else:
        ranking_season = get_or_create_active_season()
        recalculate_ranking_internal(ranking_season.id)

    # Solo salen en el ranking los jugadores inscritos (pagados) en la temporada.
    paid_ids = get_paid_profile_ids(ranking_season.id)

    query = PlayerProfile.query.join(User)
    if level and level != "Todos":
        query = query.filter(PlayerProfile.level == level)
    players = [
        player
        for player in query.filter(PlayerProfile.status == "approved").all()
        if player.id in paid_ids
    ]

    return jsonify([player.serialize_public() for player in sort_ranking(players)]), 200


@api.route("/players", methods=["GET"])
@jwt_required
def get_players():
    players = (
        PlayerProfile.query.filter_by(status="approved")
        .order_by(PlayerProfile.level.asc())
        .all()
    )
    return jsonify([player.serialize_public() for player in players]), 200


@api.route("/players/<int:profile_id>", methods=["GET"])
@jwt_required
def get_player(profile_id):
    """Perfil público de un jugador: datos, posición en su nivel y partidos de la temporada."""
    player = PlayerProfile.query.get(profile_id)
    if not player or player.status != "approved":
        return jsonify({"msg": "Jugador no encontrado"}), 404

    season = assign_old_matches_to_active_season()
    recalculate_ranking_internal(season.id)

    paid_ids = get_paid_profile_ids(season.id)
    same_level = sort_ranking(
        [
            other
            for other in PlayerProfile.query.filter_by(
                status="approved", level=player.level
            ).all()
            if other.id in paid_ids and other.is_ranked()
        ]
    )

    position = None
    for index, other in enumerate(same_level, start=1):
        if other.id == player.id:
            position = index
            break

    matches = (
        Match.query.filter(
            Match.status == "confirmed",
            Match.season_id == season.id,
            or_(
                Match.team_a_player_1_id == player.id,
                Match.team_a_player_2_id == player.id,
                Match.team_b_player_1_id == player.id,
                Match.team_b_player_2_id == player.id,
            ),
        )
        .order_by(Match.played_at.desc())
        .all()
    )

    return jsonify(
        {
            "player": player.serialize_public(),
            "season": season.serialize(),
            "ranking": {
                "position": position if player.is_ranked() else None,
                "total": len(same_level),
                "level": player.level,
                "is_ranked": player.is_ranked(),
                "matches_played": player.matches_played,
                "min_matches_to_rank": MIN_MATCHES_TO_RANK,
            },
            "matches": [match.serialize() for match in matches],
        }
    ), 200


# =========================
# MATCH RESULTS
# =========================

@api.route("/matches", methods=["GET"])
@jwt_required
def get_matches():
    run_background_checks()

    assign_old_matches_to_active_season()

    season_id = request.args.get("season_id")

    query = Match.query.filter_by(status="confirmed")

    if season_id:
        query = query.filter_by(season_id=season_id)
    else:
        active_season = get_or_create_active_season()
        query = query.filter_by(season_id=active_season.id)

    matches = query.order_by(Match.created_at.desc()).all()

    return jsonify([match.serialize() for match in matches]), 200


@api.route("/matches", methods=["POST"])
@jwt_required
def create_match():
    active_season = assign_old_matches_to_active_season()

    current_user = get_current_user()

    if not current_user:
        return jsonify({"msg": "Usuario no encontrado"}), 404

    if not current_user.profile:
        return jsonify({"msg": "Usuario sin perfil de jugador"}), 400

    current_profile = current_user.profile

    if current_profile.status != "approved":
        return jsonify({"msg": "Tu perfil debe estar aprobado para subir resultados"}), 403

    data = request.get_json() or {}

    open_match_id = data.get("open_match_id")
    open_match = None

    if open_match_id:
        try:
            open_match_id = int(open_match_id)
        except (ValueError, TypeError):
            return jsonify({"msg": "Partido abierto no válido"}), 400

        open_match = OpenMatch.query.get(open_match_id)

        if not open_match:
            return jsonify({"msg": "Partido abierto no encontrado"}), 404

        if open_match.status != "closed":
            return jsonify({"msg": "El partido abierto todavía no está cerrado"}), 400

        if open_match.result_match_id:
            return jsonify({"msg": "Este partido abierto ya tiene un resultado subido"}), 400

        # El cierre por cuatro inscritos no significa que el encuentro haya terminado.
        # El servidor impide registrar resultados hasta agotar la reserva.
        if not open_match.match_date or not open_match.match_time:
            return jsonify({"msg": "El partido no tiene fecha u hora configurada"}), 400

        match_end = get_scheduled_match_end(
            open_match.match_date, open_match.match_time
        )
        if get_local_match_now() < match_end:
            return jsonify({
                "msg": (
                    "Todavía no puedes subir el resultado. "
                    "La reserva termina el "
                    f"{match_end.strftime('%d/%m/%Y a las %H:%M')} "
                    "(hora de España)."
                ),
                "available_at": match_end.isoformat(),
            }), 400

    required_fields = [
        "level",
        "team_a_player_1_id",
        "team_a_player_2_id",
        "team_b_player_1_id",
        "team_b_player_2_id",
        "score",
    ]

    for field in required_fields:
        if not data.get(field):
            return jsonify({"msg": f"Falta el campo {field}"}), 400

    try:
        team_a_player_1_id = int(data.get("team_a_player_1_id"))
        team_a_player_2_id = int(data.get("team_a_player_2_id"))
        team_b_player_1_id = int(data.get("team_b_player_1_id"))
        team_b_player_2_id = int(data.get("team_b_player_2_id"))
    except (ValueError, TypeError):
        return jsonify({"msg": "Los jugadores seleccionados no son válidos"}), 400

    player_ids = [
        team_a_player_1_id,
        team_a_player_2_id,
        team_b_player_1_id,
        team_b_player_2_id,
    ]

    if len(player_ids) != len(set(player_ids)):
        return jsonify({"msg": "No puedes repetir jugadores en el mismo partido"}), 400

    if current_profile.id not in player_ids:
        return jsonify(
            {
                "msg": "Para subir un resultado tienes que ser uno de los 4 jugadores del partido"
            }
        ), 403

    players_by_id = {}

    for player_id in player_ids:
        profile = PlayerProfile.query.get(player_id)

        if not profile:
            return jsonify({"msg": "Uno de los jugadores no existe"}), 404

        if profile.status != "approved":
            return jsonify({"msg": "Todos los jugadores deben estar aprobados"}), 400
        if not is_registered(profile, active_season):
            return jsonify(
                {"msg": "Los 4 jugadores tienen que estar inscritos en la temporada"}
            ), 400
        players_by_id[player_id] = profile

    if open_match:
        open_match_player_ids = [
            open_match.team_a_player_1_id,
            open_match.team_a_player_2_id,
            open_match.team_b_player_1_id,
            open_match.team_b_player_2_id,
        ]

        if None in open_match_player_ids:
            return jsonify({"msg": "El partido abierto no tiene parejas creadas"}), 400

        if set(player_ids) != set(open_match_player_ids):
            return jsonify(
                {"msg": "Los jugadores no coinciden con el partido abierto"}
            ), 400

        if data.get("level") != open_match.level:
            return jsonify(
                {"msg": "El nivel no coincide con el partido abierto"}
            ), 400

    # El ganador no se elige: se deduce del marcador (gana quien se lleva 2 sets).
    score_result = analyze_score(data.get("score"))
    if not score_result["ok"]:
        return jsonify({"msg": score_error_message(score_result)}), 400
    winner_team = score_result["winner"]

    if data.get("played_at"):
        try:
            played_at = datetime.fromisoformat(data.get("played_at"))
        except ValueError:
            return jsonify({"msg": "Fecha no válida"}), 400
    else:
        played_at = datetime.utcnow()

    match = Match(
        season_id=active_season.id,
        level=data.get("level"),
        team_a_player_1_id=team_a_player_1_id,
        team_a_player_2_id=team_a_player_2_id,
        team_b_player_1_id=team_b_player_1_id,
        team_b_player_2_id=team_b_player_2_id,
        score=score_result["normalized"],
        winner_team=winner_team,
        club=data.get("club", "").strip(),
        played_at=played_at,
        status="pending",
        submitted_by_id=current_user.id,
        submitted_by_profile_id=current_profile.id,
        confirmed_by_profile_id=None,
        confirmed_at=None,
    )

    db.session.add(match)
    db.session.flush()

    if open_match:
        open_match.result_match_id = match.id

    # Solo uno de los dos jugadores de la pareja rival debe validar.
    rival_profile_ids = get_match_validation_team_ids(match)
    for profile_id in rival_profile_ids:
        rival = players_by_id.get(profile_id)
        if rival and rival.user_id:
            create_notification(
                user_id=rival.user_id,
                title="Resultado pendiente de validación",
                message=(
                    f"Se ha subido un resultado en {match.club or 'tu partido'}. "
                    "Revisa el marcador y acéptalo o recházalo."
                ),
                notification_type="match_validation_pending",
                open_match_id=open_match.id if open_match else None,
            )

    db.session.commit()

    return jsonify(
        {
            "msg": "Resultado enviado. Está pendiente de que uno de los rivales lo valide.",
            "match": match.serialize(),
            "open_match": open_match.serialize(get_current_user()) if open_match else None,
        }
    ), 201


# =========================
# NOTIFICATIONS
# =========================

@api.route("/notifications", methods=["GET"])
@jwt_required
def get_notifications():
    current_user = get_current_user()

    if not current_user:
        return jsonify({"msg": "Usuario no encontrado"}), 404

    query = Notification.query.filter_by(user_id=current_user.id)

    # Por defecto solo las no leídas; con ?all=1 también el historial.
    if request.args.get("all") != "1":
        query = query.filter_by(is_read=False)

    notifications = query.order_by(
        Notification.created_at.desc(), Notification.id.desc()
    ).all()

    return jsonify([notification.serialize() for notification in notifications]), 200


@api.route("/notifications/read-all", methods=["PUT"])
@jwt_required
def mark_all_notifications_as_read():
    current_user = get_current_user()
    if not current_user:
        return jsonify({"msg": "Usuario no encontrado"}), 404

    updated = Notification.query.filter_by(
        user_id=current_user.id, is_read=False
    ).update({"is_read": True})
    db.session.commit()

    return jsonify({"msg": "Avisos marcados como leídos", "updated": updated}), 200


@api.route("/notifications/<int:notification_id>/read", methods=["PUT"])
@jwt_required
def mark_notification_as_read(notification_id):
    current_user = get_current_user()

    if not current_user:
        return jsonify({"msg": "Usuario no encontrado"}), 404

    notification = Notification.query.get(notification_id)

    if not notification:
        return jsonify({"msg": "Notificación no encontrada"}), 404

    if notification.user_id != current_user.id:
        return jsonify({"msg": "No autorizado"}), 403

    notification.is_read = True
    db.session.commit()

    return jsonify(
        {
            "msg": "Notificación marcada como leída",
            "notification": notification.serialize(),
        }
    ), 200


@api.route("/matches/pending-validation", methods=["GET"])
@jwt_required
def get_matches_pending_validation():
    run_background_checks()

    """Resultados pendientes que el usuario puede validar, y los que ha enviado."""
    profile = get_current_profile()
    if not profile:
        return jsonify({"msg": "Perfil no encontrado"}), 404

    pending_matches = Match.query.filter_by(status="pending").order_by(
        Match.created_at.desc()
    ).all()

    to_validate = []
    submitted = []

    for match in pending_matches:
        if profile.id in get_match_validation_team_ids(match):
            to_validate.append(match.serialize())
        elif match.submitted_by_profile_id == profile.id:
            submitted.append(match.serialize())

    return jsonify({"to_validate": to_validate, "submitted": submitted}), 200


@api.route("/matches/<int:match_id>/confirm", methods=["POST"])
@jwt_required
def confirm_match(match_id):
    current_profile = get_current_profile()

    if not current_profile:
        return jsonify({"msg": "Perfil no encontrado"}), 404

    match = Match.query.get(match_id)

    if not match:
        return jsonify({"msg": "Partido no encontrado"}), 404

    if match.status != "pending":
        return jsonify({"msg": "Este partido ya no está pendiente"}), 400

    validation_team_ids = get_match_validation_team_ids(match)

    if current_profile.id not in validation_team_ids:
        return jsonify(
            {"msg": "Solo un jugador de la pareja rival puede validar este resultado"}
        ), 403

    match.status = "confirmed"
    match.confirmed_by_profile_id = current_profile.id
    match.confirmed_at = datetime.utcnow()

    db.session.commit()

    recalculate_ranking_internal(match.season_id)

    # Aviso (y email) a los cuatro jugadores, menos al que acaba de confirmar.
    place = f" en {match.club}" if match.club else ""
    notified_users = set()
    for player in [
        match.team_a_player_1,
        match.team_a_player_2,
        match.team_b_player_1,
        match.team_b_player_2,
    ]:
        if not player or not player.user_id:
            continue
        if player.user_id == current_profile.user_id or player.user_id in notified_users:
            continue
        notified_users.add(player.user_id)
        create_notification(
            user_id=player.user_id,
            title="Resultado confirmado",
            message=f"Resultado del partido{place}: {match.score}. El ranking ya está actualizado.",
            notification_type="match_validated",
        )
    db.session.commit()

    return jsonify(
        {
            "msg": "Resultado aceptado correctamente. El ranking se ha actualizado.",
            "match": match.serialize(),
        }
    ), 200


@api.route("/matches/<int:match_id>/reject", methods=["POST"])
@jwt_required
def reject_match(match_id):
    current_profile = get_current_profile()

    if not current_profile:
        return jsonify({"msg": "Perfil no encontrado"}), 404

    match = Match.query.get(match_id)

    if not match:
        return jsonify({"msg": "Partido no encontrado"}), 404

    if match.status != "pending":
        return jsonify({"msg": "Este partido ya no está pendiente"}), 400

    validation_team_ids = get_match_validation_team_ids(match)

    if current_profile.id not in validation_team_ids:
        return jsonify(
            {"msg": "Solo un jugador de la pareja rival puede rechazar este resultado"}
        ), 403

    match.status = "rejected"
    match.rejected_by_profile_id = current_profile.id
    match.rejected_at = datetime.utcnow()

    if match.submitted_by:
        create_notification(
            user_id=match.submitted_by.id,
            title="Resultado rechazado",
            message="Un rival ha rechazado el marcador. El administrador debe revisar la disputa.",
            notification_type="match_validation_rejected",
        )

    db.session.commit()

    return jsonify(
        {
            "msg": "Resultado rechazado correctamente. No se guardará en resultados.",
            "match": match.serialize(),
        }
    ), 200


# =========================
# OPEN MATCHES
# =========================

@api.route("/open-matches", methods=["GET"])
@jwt_required
def get_open_matches():
    run_background_checks()

    current_user = get_current_user()

    if not current_user:
        return jsonify({"msg": "Usuario no encontrado"}), 404

    query = OpenMatch.query

    query = query.filter(OpenMatch.result_match_id.is_(None))
    query = query.filter(OpenMatch.status != "cancelled")

    if not current_user.is_admin:
        if not current_user.profile:
            return jsonify({"msg": "Perfil no encontrado"}), 404
        # Sin inscripción pagada no se ven partidos.
        if not is_registered(current_user.profile, get_or_create_active_season()):
            return jsonify([]), 200
        query = query.filter(OpenMatch.level == current_user.profile.level)

    open_matches = query.order_by(
        OpenMatch.match_date.asc(),
        OpenMatch.match_time.asc(),
    ).all()

    return jsonify([open_match.serialize(current_user) for open_match in open_matches]), 200


@api.route("/admin/open-matches", methods=["POST"])
@jwt_required
def admin_create_open_match():
    expire_old_open_matches()

    current_user_id = get_jwt_identity()

    if not is_admin_user(current_user_id):
        return jsonify({"msg": "No autorizado"}), 403

    data = request.get_json() or {}

    required_fields = ["level", "club", "match_date", "match_time"]

    for field in required_fields:
        if not data.get(field):
            return jsonify({"msg": f"Falta el campo {field}"}), 400

    try:
        match_date = datetime.strptime(data.get("match_date"), "%Y-%m-%d").date()
    except ValueError:
        return jsonify({"msg": "Fecha no válida"}), 400

    try:
        match_time = datetime.strptime(data.get("match_time"), "%H:%M").time()
    except ValueError:
        return jsonify({"msg": "Hora no válida"}), 400

    match_datetime = get_scheduled_match_start(match_date, match_time)

    if match_datetime < get_local_match_now():
        return jsonify(
            {"msg": "No puedes crear un partido con una fecha u hora pasada"}
        ), 400

    open_match = OpenMatch(
        level=data.get("level"),
        club=data.get("club").strip(),
        match_date=match_date,
        match_time=match_time,
        max_players=4,
        status="open",
        description=data.get("description", "").strip(),
        created_by_id=current_user_id,
    )

    db.session.add(open_match)
    db.session.flush()

    players_to_notify = PlayerProfile.query.filter_by(
        level=open_match.level,
        status="approved",
    ).all()

    for player in players_to_notify:
        if player.user_id:
            create_notification(
                user_id=player.user_id,
                title=f"Nuevo partido en {open_match.level}",
                message=(
                    f"El admin ha abierto un partido en {open_match.club} "
                    f"el {open_match.match_date.strftime('%d/%m/%Y')} "
                    f"a las {open_match.match_time.strftime('%H:%M')}."
                ),
                notification_type="open_match_created",
                open_match_id=open_match.id,
            )

    db.session.commit()

    return jsonify(
        {
            "msg": "Partido abierto creado correctamente",
            "open_match": open_match.serialize(get_current_user()),
        }
    ), 201


@api.route("/open-matches/<int:open_match_id>/join", methods=["POST"])
@jwt_required
def join_open_match(open_match_id):
    expire_old_open_matches()

    current_profile = get_current_profile()

    if not current_profile:
        return jsonify({"msg": "Perfil no encontrado"}), 404

    if current_profile.status != "approved":
        return jsonify(
            {"msg": "Tu perfil debe estar aprobado para unirte a partidos"}
        ), 403

    if not is_registered(current_profile, get_or_create_active_season()):
        return jsonify(
            {"msg": REGISTRATION_REQUIRED_MSG, "code": "registration_required"}
        ), 402

    open_match = OpenMatch.query.get(open_match_id)

    if not open_match:
        return jsonify({"msg": "Partido no encontrado"}), 404

    if open_match.status == "cancelled":
        return jsonify(
            {"msg": "Este partido ya no está disponible porque la fecha ha pasado"}
        ), 400

    if open_match.status != "open":
        return jsonify({"msg": "Este partido ya está cerrado"}), 400

    if open_match.result_match_id:
        return jsonify({"msg": "Este partido ya tiene resultado subido"}), 400

    if open_match.match_date and open_match.match_time:
        match_datetime = get_scheduled_match_start(
            open_match.match_date, open_match.match_time
        )

        if match_datetime < get_local_match_now():
            open_match.status = "cancelled"
            db.session.commit()

            return jsonify(
                {"msg": "Este partido ya no está disponible porque la fecha ha pasado"}
            ), 400

    if open_match.level != current_profile.level:
        return jsonify(
            {"msg": "Solo puedes apuntarte a partidos de tu nivel"}
        ), 403

    already_joined = OpenMatchPlayer.query.filter_by(
        open_match_id=open_match.id,
        player_profile_id=current_profile.id,
    ).first()

    if already_joined:
        return jsonify({"msg": "Ya estás apuntado a este partido"}), 400

    current_players_count = OpenMatchPlayer.query.filter_by(
        open_match_id=open_match.id
    ).count()

    if current_players_count >= open_match.max_players:
        return jsonify({"msg": "El partido ya está completo"}), 400

    existing_players = OpenMatchPlayer.query.filter_by(
        open_match_id=open_match.id
    ).all()

    open_match_player = OpenMatchPlayer(
        open_match_id=open_match.id,
        player_profile_id=current_profile.id,
    )

    db.session.add(open_match_player)
    db.session.flush()

    updated_players_count = current_players_count + 1

    for existing_player in existing_players:
        player_profile = existing_player.player_profile

        if player_profile and player_profile.user_id:
            create_notification(
                user_id=player_profile.user_id,
                title="Nuevo jugador apuntado",
                # Sin nombre: los jugadores no se ven hasta que el partido se llena.
                message=(
                    f"Se ha apuntado un jugador más al partido en {open_match.club}. "
                    f"Ya sois {updated_players_count}/{open_match.max_players} jugadores."
                ),
                notification_type="open_match_joined",
                open_match_id=open_match.id,
            )

    was_closed = close_open_match_if_full(open_match)

    db.session.commit()
    db.session.refresh(open_match)

    if was_closed:
        response_message = (
            "Te has unido al partido correctamente. "
            "El partido ya está completo y las parejas se han creado automáticamente."
        )
    else:
        response_message = "Te has unido al partido correctamente"

    return jsonify(
        {
            "msg": response_message,
            "open_match": open_match.serialize(get_current_user()),
        }
    ), 200


@api.route("/open-matches/<int:open_match_id>/leave", methods=["DELETE"])
@jwt_required
def leave_open_match(open_match_id):
    current_profile = get_current_profile()

    if not current_profile:
        return jsonify({"msg": "Perfil no encontrado"}), 404

    open_match = OpenMatch.query.get(open_match_id)

    if not open_match:
        return jsonify({"msg": "Partido no encontrado"}), 404

    if open_match.status not in ("open", "closed") or open_match.result_match_id:
        return jsonify({"msg": "Ya no puedes salir de este partido"}), 400

    open_match_player = OpenMatchPlayer.query.filter_by(
        open_match_id=open_match.id,
        player_profile_id=current_profile.id,
    ).first()

    if not open_match_player:
        return jsonify({"msg": "No estás apuntado a este partido"}), 400

    time_until_match = None
    if open_match.match_date and open_match.match_time:
        match_datetime = get_scheduled_match_start(
            open_match.match_date, open_match.match_time
        )
        time_until_match = match_datetime - get_local_match_now()

        if time_until_match <= timedelta(0):
            return jsonify({"msg": "El partido ya ha empezado"}), 400

    has_replacement = open_match.status == "closed" and len(open_match.waitlist) > 0
    within_24h = time_until_match is not None and time_until_match <= timedelta(hours=24)

    # A menos de 24 horas solo puedes salir si alguien de la lista de espera ocupa tu plaza.
    if within_24h and not has_replacement:
        return jsonify(
            {
                "msg": "No puedes salirte del partido cuando faltan menos de 24 horas "
                "(salvo que haya alguien en la lista de espera)."
            }
        ), 400

    was_closed = open_match.status == "closed"
    db.session.delete(open_match_player)
    db.session.flush()
    db.session.refresh(open_match)

    if was_closed and has_replacement:
        msg = promote_from_waitlist(open_match)
    elif was_closed:
        reopen_open_match(open_match)
        msg = "Has salido del partido. Ha vuelto a quedar abierto con una plaza libre."
    else:
        msg = "Has salido del partido correctamente"

    db.session.commit()
    db.session.refresh(open_match)

    return jsonify(
        {
            "msg": msg,
            "open_match": open_match.serialize(get_current_user()),
        }
    ), 200


def promote_from_waitlist(open_match):
    """Alguien se ha salido de un partido completo: entra el primero de la lista de espera."""
    first = open_match.waitlist[0]
    new_profile = first.player_profile

    db.session.add(
        OpenMatchPlayer(open_match_id=open_match.id, player_profile_id=new_profile.id)
    )
    db.session.delete(first)
    db.session.flush()
    db.session.refresh(open_match)

    assign_teams(open_match, [item.player_profile for item in open_match.players])

    if new_profile.user_id:
        create_notification(
            user_id=new_profile.user_id,
            title="¡Entras en el partido!",
            message=(
                f"Se ha liberado una plaza en el partido de {open_match.club} "
                f"({open_match.match_date.strftime('%d/%m')} a las "
                f"{open_match.match_time.strftime('%H:%M')}) y eras el primero de la "
                "lista de espera. Ya estás dentro."
            ),
            notification_type="waitlist_promoted",
            open_match_id=open_match.id,
        )

    for item in open_match.players:
        profile = item.player_profile
        if profile and profile.user_id and profile.id != new_profile.id:
            create_notification(
                user_id=profile.user_id,
                title="Cambio en el partido",
                message=(
                    f"Un jugador se ha salido del partido en {open_match.club} y ha "
                    "entrado otro de la lista de espera. Las parejas se han actualizado."
                ),
                notification_type="open_match_changed",
                open_match_id=open_match.id,
            )

    return "Has salido del partido. Ha entrado el primero de la lista de espera."


def reopen_open_match(open_match):
    """Un partido completo vuelve a tener plaza libre (y no había lista de espera)."""
    open_match.status = "open"
    open_match.closed_at = None
    open_match.team_a_player_1_id = None
    open_match.team_a_player_2_id = None
    open_match.team_b_player_1_id = None
    open_match.team_b_player_2_id = None

    for item in open_match.players:
        profile = item.player_profile
        if profile and profile.user_id:
            create_notification(
                user_id=profile.user_id,
                title="Se ha liberado una plaza",
                message=(
                    f"Un jugador se ha salido del partido en {open_match.club}. "
                    "Vuelve a estar abierto hasta que se complete."
                ),
                notification_type="open_match_reopened",
                open_match_id=open_match.id,
            )


@api.route("/open-matches/<int:open_match_id>/waitlist", methods=["POST"])
@jwt_required
def join_waitlist(open_match_id):
    current_user = get_current_user()
    current_profile = get_current_profile()

    if not current_profile:
        return jsonify({"msg": "Perfil no encontrado"}), 404

    if current_profile.status != "approved":
        return jsonify({"msg": "Tu perfil todavía no está aprobado"}), 403

    if not is_registered(current_profile, get_or_create_active_season()):
        return jsonify({"msg": "Tienes que estar inscrito en la temporada para jugar"}), 403

    open_match = OpenMatch.query.get(open_match_id)

    if not open_match:
        return jsonify({"msg": "Partido no encontrado"}), 404

    if open_match.status != "closed" or open_match.result_match_id:
        return jsonify({"msg": "La lista de espera es solo para partidos completos"}), 400

    if open_match.level != current_profile.level:
        return jsonify({"msg": "Este partido no es de tu nivel"}), 403

    if open_match.match_date and open_match.match_time:
        start = get_scheduled_match_start(open_match.match_date, open_match.match_time)
        if start <= get_local_match_now():
            return jsonify({"msg": "El partido ya ha empezado"}), 400

    if any(item.player_profile_id == current_profile.id for item in open_match.players):
        return jsonify({"msg": "Ya juegas este partido"}), 400

    if any(item.player_profile_id == current_profile.id for item in open_match.waitlist):
        return jsonify({"msg": "Ya estás en la lista de espera"}), 400

    db.session.add(
        OpenMatchWaitlist(open_match_id=open_match.id, player_profile_id=current_profile.id)
    )
    db.session.commit()
    db.session.refresh(open_match)

    return jsonify(
        {
            "msg": "Te has apuntado a la lista de espera. Si alguien se sale, entras tú y te avisamos.",
            "open_match": open_match.serialize(current_user),
        }
    ), 201


@api.route("/open-matches/<int:open_match_id>/waitlist", methods=["DELETE"])
@jwt_required
def leave_waitlist(open_match_id):
    current_profile = get_current_profile()

    if not current_profile:
        return jsonify({"msg": "Perfil no encontrado"}), 404

    item = OpenMatchWaitlist.query.filter_by(
        open_match_id=open_match_id, player_profile_id=current_profile.id
    ).first()

    if not item:
        return jsonify({"msg": "No estás en la lista de espera"}), 400

    open_match = item.open_match
    db.session.delete(item)
    db.session.commit()
    db.session.refresh(open_match)

    return jsonify(
        {
            "msg": "Has salido de la lista de espera",
            "open_match": open_match.serialize(get_current_user()),
        }
    ), 200


@api.route("/admin/open-matches/<int:open_match_id>", methods=["DELETE"])
@jwt_required
def admin_delete_open_match(open_match_id):
    current_user_id = get_jwt_identity()

    if not is_admin_user(current_user_id):
        return jsonify({"msg": "No autorizado"}), 403

    open_match = OpenMatch.query.get(open_match_id)

    if not open_match:
        return jsonify({"msg": "Partido no encontrado"}), 404

    db.session.delete(open_match)
    db.session.commit()

    return jsonify({"msg": "Partido eliminado correctamente"}), 200


# =========================
# RULES
# =========================

@api.route("/rules", methods=["GET"])
@jwt_required
def get_rules():
    rules = Rules.query.first()

    if not rules:
        return jsonify(
            {
                "title": "Normas de Fuera de Pista",
                "content": "Todavía no se han publicado normas.",
            }
        ), 200

    return jsonify(rules.serialize()), 200


@api.route("/admin/rules", methods=["PUT"])
@jwt_required
def update_rules():
    current_user_id = get_jwt_identity()

    if not is_admin_user(current_user_id):
        return jsonify({"msg": "No autorizado"}), 403

    data = request.get_json() or {}

    if not data.get("title") or not data.get("content"):
        return jsonify({"msg": "Título y contenido son obligatorios"}), 400

    rules = Rules.query.first()

    if not rules:
        rules = Rules(
            title=data.get("title"),
            content=data.get("content"),
            updated_by_id=current_user_id,
        )
        db.session.add(rules)
    else:
        rules.title = data.get("title")
        rules.content = data.get("content")
        rules.updated_by_id = current_user_id
        rules.updated_at = datetime.utcnow()

    db.session.commit()

    return jsonify(
        {
            "msg": "Normas actualizadas correctamente",
            "rules": rules.serialize(),
        }
    ), 200


# =========================
# ADMIN PLAYERS
# =========================

@api.route("/admin/players", methods=["GET"])
@jwt_required
def admin_get_players():
    current_user_id = get_jwt_identity()

    if not is_admin_user(current_user_id):
        return jsonify({"msg": "No autorizado"}), 403

    status = request.args.get("status")
    level = request.args.get("level")

    query = PlayerProfile.query.join(User)

    if status and status != "Todos":
        query = query.filter(PlayerProfile.status == status)

    if level and level != "Todos":
        query = query.filter(PlayerProfile.level == level)

    players = query.order_by(PlayerProfile.created_at.desc()).all()

    return jsonify([player.serialize() for player in players]), 200


@api.route("/admin/players/<int:profile_id>", methods=["PUT"])
@jwt_required
def admin_update_player(profile_id):
    current_user_id = get_jwt_identity()

    if not is_admin_user(current_user_id):
        return jsonify({"msg": "No autorizado"}), 403

    profile = PlayerProfile.query.get(profile_id)

    if not profile:
        return jsonify({"msg": "Jugador no encontrado"}), 404

    user = User.query.get(profile.user_id)

    if not user:
        return jsonify({"msg": "Usuario no encontrado"}), 404

    data = request.get_json() or {}

    if "status" in data:
        if data["status"] not in ["pending", "approved", "rejected"]:
            return jsonify({"msg": "Estado no válido"}), 400
        new_level = data.get("level", profile.level)
        if data["status"] == "approved" and (
            not new_level or new_level == "No lo sé / quiero que me valoréis"
        ):
            return jsonify(
                {"msg": "Asigna un nivel al jugador antes de aprobarlo"}
            ), 400
        profile.status = data["status"]

    if "level" in data:
        if not data["level"]:
            return jsonify({"msg": "El nivel no puede estar vacío"}), 400

        profile.level = data["level"]

    if "position" in data:
        if not data["position"]:
            return jsonify({"msg": "La posición no puede estar vacía"}), 400

        profile.position = data["position"]

    if "name" in data:
        if not data["name"].strip():
            return jsonify({"msg": "El nombre no puede estar vacío"}), 400

        user.name = data["name"].strip()

    if "last_name" in data:
        if not data["last_name"].strip():
            return jsonify({"msg": "Los apellidos no pueden estar vacíos"}), 400

        user.last_name = data["last_name"].strip()

    if "nickname" in data:
        nickname = data["nickname"].strip()

        if not nickname:
            return jsonify({"msg": "El nickname no puede estar vacío"}), 400

        existing_nickname = User.query.filter(
            User.nickname == nickname,
            User.id != user.id,
        ).first()

        if existing_nickname:
            return jsonify({"msg": "Ya existe otro usuario con este nickname"}), 400

        user.nickname = nickname

    if "email" in data:
        email = data["email"].lower().strip()

        if not email:
            return jsonify({"msg": "El email no puede estar vacío"}), 400

        existing_email = User.query.filter(
            User.email == email,
            User.id != user.id,
        ).first()

        if existing_email:
            return jsonify({"msg": "Ya existe otro usuario con este email"}), 400

        user.email = email

    if "phone" in data:
        user.phone = data["phone"].strip()

    if "instagram" in data:
        user.instagram = data["instagram"].strip()

    db.session.commit()

    active_season = get_or_create_active_season()
    recalculate_ranking_internal(active_season.id)

    return jsonify(
        {
            "msg": "Jugador actualizado correctamente",
            "player": profile.serialize(),
        }
    ), 200


@api.route("/admin/players/<int:profile_id>", methods=["DELETE"])
@jwt_required
def admin_delete_player(profile_id):
    current_user_id = get_jwt_identity()

    if not is_admin_user(current_user_id):
        return jsonify({"msg": "No autorizado"}), 403

    profile = PlayerProfile.query.get(profile_id)

    if not profile:
        return jsonify({"msg": "Jugador no encontrado"}), 404

    user = User.query.get(profile.user_id)

    if user and user.is_admin:
        return jsonify({"msg": "No puedes eliminar un administrador"}), 400

    related_matches = Match.query.filter(
        or_(
            Match.team_a_player_1_id == profile.id,
            Match.team_a_player_2_id == profile.id,
            Match.team_b_player_1_id == profile.id,
            Match.team_b_player_2_id == profile.id,
        )
    ).all()

    for match in related_matches:
        db.session.delete(match)

    SeasonRegistration.query.filter_by(profile_id=profile.id).delete()

    if user:
        db.session.delete(user)
    else:
        db.session.delete(profile)

    db.session.commit()

    active_season = get_or_create_active_season()
    recalculate_ranking_internal(active_season.id)

    return jsonify({"msg": "Jugador eliminado correctamente"}), 200


# =========================
# ADMIN MATCHES
# =========================

@api.route("/admin/matches", methods=["GET"])
@jwt_required
def admin_get_matches():
    current_user_id = get_jwt_identity()

    if not is_admin_user(current_user_id):
        return jsonify({"msg": "No autorizado"}), 403

    assign_old_matches_to_active_season()

    season_id = request.args.get("season_id")
    status = request.args.get("status")

    query = Match.query

    if season_id:
        query = query.filter_by(season_id=season_id)

    if status and status != "Todos":
        query = query.filter_by(status=status)

    matches = query.order_by(Match.created_at.desc()).all()

    return jsonify([match.serialize() for match in matches]), 200


@api.route("/admin/matches/<int:match_id>", methods=["DELETE"])
@jwt_required
def admin_delete_match(match_id):
    current_user_id = get_jwt_identity()

    if not is_admin_user(current_user_id):
        return jsonify({"msg": "No autorizado"}), 403

    match = Match.query.get(match_id)

    if not match:
        return jsonify({"msg": "Partido no encontrado"}), 404

    season_id = match.season_id

    db.session.delete(match)
    db.session.commit()

    recalculate_ranking_internal(season_id)

    return jsonify({"msg": "Partido eliminado correctamente"}), 200


@api.route("/admin/recalculate-ranking", methods=["POST"])
@jwt_required
def admin_recalculate_ranking():
    current_user_id = get_jwt_identity()

    if not is_admin_user(current_user_id):
        return jsonify({"msg": "No autorizado"}), 403

    active_season = assign_old_matches_to_active_season()
    recalculate_ranking_internal(active_season.id)

    return jsonify({"msg": "Ranking recalculado correctamente"}), 200


# =========================
# ADMIN SEASONS
# =========================

@api.route("/admin/seasons/create", methods=["POST"])
@jwt_required
def admin_create_season():
    current_user_id = get_jwt_identity()

    if not is_admin_user(current_user_id):
        return jsonify({"msg": "No autorizado"}), 403

    data = request.get_json() or {}

    period = season_period_for(get_local_match_now())
    name = (data.get("name") or "").strip() or period["name"]

    active_season = Season.query.filter_by(is_active=True, is_closed=False).first()

    if active_season:
        return jsonify(
            {
                "msg": "Ya existe una temporada activa. Cierra la actual antes de crear otra."
            }
        ), 400

    season = Season(
        name=name,
        start_date=period["start"],
        end_date=period["end"],
        price_cents=SEASON_PRICE_CENTS,
        is_active=True,
        is_closed=False,
    )

    db.session.add(season)
    db.session.commit()

    return jsonify(
        {
            "msg": "Temporada creada correctamente",
            "season": season.serialize(),
        }
    ), 201


@api.route("/admin/seasons/close", methods=["POST"])
@jwt_required
def admin_close_current_season():
    current_user_id = get_jwt_identity()

    if not is_admin_user(current_user_id):
        return jsonify({"msg": "No autorizado"}), 403

    data = request.get_json() or {}

    active_season = assign_old_matches_to_active_season()

    next_period = season_period_after(active_season.start_date)
    next_season_name = (data.get("next_season_name") or "").strip() or next_period["name"]

    recalculate_ranking_internal(active_season.id)

    create_season_snapshots(active_season)

    active_season.is_active = False
    active_season.is_closed = True
    active_season.end_date = active_season.end_date or datetime.utcnow()
    active_season.closed_at = datetime.utcnow()

    new_season = Season(
        name=next_season_name,
        start_date=next_period["start"],
        end_date=next_period["end"],
        price_cents=SEASON_PRICE_CENTS,
        is_active=True,
        is_closed=False,
    )

    db.session.add(new_season)

    # Aviso a cada jugador que ha jugado: ya tiene su tarjeta de la temporada.
    for snapshot in SeasonRankingSnapshot.query.filter_by(season_id=active_season.id).all():
        player = PlayerProfile.query.get(snapshot.profile_id)
        if snapshot.matches_played and player and player.user_id:
            create_notification(
                user_id=player.user_id,
                title=f"Tu {active_season.name} en una tarjeta",
                message="Tu título de la temporada, tus números y tu mejor partido. Para presumir.",
                notification_type="season_wrapped",
            )

    db.session.commit()

    reset_current_ranking_stats()

    return jsonify(
        {
            "msg": "Temporada cerrada correctamente. Nueva temporada creada.",
            "closed_season": active_season.serialize(),
            "new_season": new_season.serialize(),
        }
    ), 200


# =========================
# INSCRIPCIÓN A LA TEMPORADA
# =========================

@api.route("/registration", methods=["GET"])
@jwt_required
def get_my_registration():
    profile = get_current_profile()
    season = assign_old_matches_to_active_season()
    return jsonify(registration_payload(profile, season)), 200


@api.route("/registration/manual", methods=["POST"])
@jwt_required
def register_manual_payment():
    """El jugador se apunta y paga por Bizum, transferencia o en mano. El admin lo confirma."""
    profile = get_current_profile()
    if not profile:
        return jsonify({"msg": "Perfil no encontrado"}), 404
    if profile.status != "approved":
        return jsonify({"msg": "Tu perfil todavía no está aprobado"}), 403

    season = assign_old_matches_to_active_season()
    registration = get_registration(season.id, profile.id)

    if registration and registration.status == "paid":
        return jsonify({"msg": "Ya estás inscrito en esta temporada"}), 400

    if not registration:
        registration = SeasonRegistration(
            season_id=season.id,
            profile_id=profile.id,
            status="pending",
            amount_cents=season.price_cents,
        )
        db.session.add(registration)

    method = (request.get_json() or {}).get("method")
    registration.method = method if method in ["bizum", "cash", "transfer"] else None
    db.session.commit()

    return jsonify(
        {
            "msg": "Apuntado. Tu inscripción se activará cuando el admin confirme el pago.",
            **registration_payload(profile, season),
        }
    ), 200


@api.route("/registration/checkout", methods=["POST"])
@jwt_required
def create_registration_checkout():
    """Crea el pago con tarjeta en Stripe y devuelve la URL a la que ir."""
    user = get_current_user()
    profile = user.profile if user else None
    if not profile:
        return jsonify({"msg": "Perfil no encontrado"}), 404
    if profile.status != "approved":
        return jsonify({"msg": "Tu perfil todavía no está aprobado"}), 403
    if not payments.card_enabled():
        return jsonify({"msg": "El pago con tarjeta no está disponible"}), 400

    season = assign_old_matches_to_active_season()
    if is_registered(profile, season):
        return jsonify({"msg": "Ya estás inscrito en esta temporada"}), 400

    try:
        session = payments.create_checkout_session(season, profile, user.email)
    except payments.PaymentError as error:
        return jsonify({"msg": str(error)}), 502

    registration = get_registration(season.id, profile.id)
    if not registration:
        registration = SeasonRegistration(
            season_id=season.id,
            profile_id=profile.id,
            status="pending",
            amount_cents=season.price_cents,
        )
        db.session.add(registration)
    registration.stripe_session_id = session.get("id")
    db.session.commit()

    return jsonify({"checkout_url": session.get("url")}), 200


@api.route("/registration/confirm", methods=["GET"])
@jwt_required
def confirm_registration_payment():
    """Al volver de Stripe: comprueba el pago y marca la inscripción como pagada."""
    profile = get_current_profile()
    if not profile:
        return jsonify({"msg": "Perfil no encontrado"}), 404

    session_id = request.args.get("session_id")
    if not session_id:
        return jsonify({"msg": "Falta el identificador del pago"}), 400

    try:
        session = payments.get_checkout_session(session_id)
    except payments.PaymentError as error:
        return jsonify({"msg": str(error)}), 502

    metadata = session.get("metadata") or {}
    if str(metadata.get("profile_id")) != str(profile.id):
        return jsonify({"msg": "Este pago no corresponde a tu cuenta"}), 403

    season = Season.query.get(int(metadata.get("season_id") or 0))
    if not season:
        return jsonify({"msg": "Temporada no encontrada"}), 404

    if session.get("payment_status") == "paid":
        mark_registration_paid(
            season, profile, "card", session.get("amount_total") or season.price_cents
        )
        db.session.commit()

    return jsonify(registration_payload(profile, season)), 200


@api.route("/admin/registrations", methods=["GET"])
@jwt_required
def admin_get_registrations():
    if not is_admin_user(get_jwt_identity()):
        return jsonify({"msg": "No autorizado"}), 403

    season_id = request.args.get("season_id")
    season = Season.query.get(season_id) if season_id else assign_old_matches_to_active_season()
    if not season:
        return jsonify({"msg": "Temporada no encontrada"}), 404

    registrations = {
        registration.profile_id: registration
        for registration in SeasonRegistration.query.filter_by(season_id=season.id).all()
    }

    order = {"pending": 0, "none": 1, "paid": 2}
    rows = []
    for player in PlayerProfile.query.filter_by(status="approved").all():
        registration = registrations.get(player.id)
        rows.append(
            {
                "player": player.serialize(),
                "status": registration.status if registration else "none",
                "registration": registration.serialize() if registration else None,
            }
        )
    rows.sort(key=lambda row: (order[row["status"]], (row["player"]["nickname"] or "").lower()))

    paid_rows = [row for row in rows if row["status"] == "paid"]

    return jsonify(
        {
            "season": season.serialize(),
            "price_cents": season.price_cents,
            "rows": rows,
            "totals": {
                "players": len(rows),
                "paid": len(paid_rows),
                "pending": len([row for row in rows if row["status"] == "pending"]),
                "unregistered": len([row for row in rows if row["status"] == "none"]),
                "collected_cents": sum(
                    row["registration"]["amount_cents"] for row in paid_rows
                ),
            },
        }
    ), 200


@api.route("/admin/registrations/<int:profile_id>", methods=["PUT"])
@jwt_required
def admin_update_registration(profile_id):
    current_user_id = get_jwt_identity()
    if not is_admin_user(current_user_id):
        return jsonify({"msg": "No autorizado"}), 403

    profile = PlayerProfile.query.get(profile_id)
    if not profile:
        return jsonify({"msg": "Jugador no encontrado"}), 404

    data = request.get_json() or {}
    season = (
        Season.query.get(data.get("season_id"))
        if data.get("season_id")
        else assign_old_matches_to_active_season()
    )
    if not season:
        return jsonify({"msg": "Temporada no encontrada"}), 404

    if data.get("status") == "paid":
        if data.get("method") not in PAYMENT_METHODS:
            return jsonify(
                {"msg": "Indica cómo ha pagado: tarjeta, Bizum, efectivo o transferencia"}
            ), 400
        try:
            amount_cents = int(data.get("amount_cents") or season.price_cents)
        except (TypeError, ValueError):
            amount_cents = season.price_cents
        mark_registration_paid(
            season, profile, data.get("method"), amount_cents, int(current_user_id)
        )
        db.session.commit()
        return jsonify({"msg": "Inscripción marcada como pagada"}), 200

    if data.get("status") == "none":
        registration = get_registration(season.id, profile.id)
        if registration:
            db.session.delete(registration)
            db.session.commit()
        return jsonify({"msg": "Inscripción anulada"}), 200

    return jsonify({"msg": "Estado no válido"}), 400


@api.route("/tasks/result-reminders", methods=["POST"])
def run_result_reminders_task():
    """
    Para un cron externo (p. ej. cron-job.org cada 15 minutos), así el aviso
    llega a su hora aunque nadie esté usando la web.
    Necesita la cabecera X-Cron-Secret con el valor de CRON_SECRET.
    """
    secret = os.getenv("CRON_SECRET")

    if not secret or request.headers.get("X-Cron-Secret") != secret:
        return jsonify({"msg": "No autorizado"}), 401

    expire_old_open_matches()
    sent = send_result_reminders()

    return jsonify({"msg": "Recordatorios revisados", "sent": sent}), 200


# =========================
# NOTIFICACIONES EN EL MÓVIL
# =========================

@api.route("/push/public-key", methods=["GET"])
def get_push_public_key():
    """Clave pública VAPID (null si las notificaciones en el móvil no están configuradas)."""
    return jsonify({"public_key": os.getenv("VAPID_PUBLIC_KEY") if push_is_configured() else None}), 200


@api.route("/push/subscribe", methods=["POST"])
@jwt_required
def push_subscribe():
    current_user = get_current_user()

    if not current_user:
        return jsonify({"msg": "Usuario no encontrado"}), 404

    data = request.get_json(silent=True) or {}
    endpoint = data.get("endpoint")
    keys = data.get("keys") or {}

    if not endpoint or not keys.get("p256dh") or not keys.get("auth"):
        return jsonify({"msg": "Suscripción no válida"}), 400

    subscription = PushSubscription.query.filter_by(endpoint=endpoint).first()

    if not subscription:
        subscription = PushSubscription(endpoint=endpoint)
        db.session.add(subscription)

    # Si el móvil lo usaba otra cuenta, pasa a esta.
    subscription.user_id = current_user.id
    subscription.p256dh = keys["p256dh"]
    subscription.auth = keys["auth"]
    subscription.user_agent = (request.headers.get("User-Agent") or "")[:255]

    db.session.commit()

    return jsonify({"msg": "Notificaciones activadas en este dispositivo"}), 201


@api.route("/push/unsubscribe", methods=["POST"])
@jwt_required
def push_unsubscribe():
    current_user = get_current_user()
    data = request.get_json(silent=True) or {}
    endpoint = data.get("endpoint")

    if endpoint and current_user:
        PushSubscription.query.filter_by(endpoint=endpoint, user_id=current_user.id).delete()
        db.session.commit()

    return jsonify({"msg": "Notificaciones desactivadas en este dispositivo"}), 200


# =========================
# LA CRÓNICA DE LA SEMANA
# =========================

# Niveles con crónica (no el de "No lo sé").
def report_levels():
    return [level for level in VALID_LEVELS if not level.startswith("No lo sé")]


def build_weekly_report(level):
    """Devuelve (y crea la primera vez) la crónica de la última semana completa del nivel."""
    import json

    from api.weekly import compute_week, last_week_bounds, write_report_text

    start, end = last_week_bounds(get_local_match_now())

    report = WeeklyReport.query.filter_by(level=level, week_start=start.date()).first()
    if report:
        return report, False

    season = get_or_create_active_season()
    paid_ids = get_paid_profile_ids(season.id)
    profiles = {
        profile.id: (profile.user.nickname if profile.user and profile.user.nickname else "Jugador")
        for profile in PlayerProfile.query.filter_by(status="approved", level=level).all()
        if profile.id in paid_ids
    }

    season_matches = Match.query.filter(
        Match.status == "confirmed",
        Match.season_id == season.id,
        Match.level == level,
    ).all()

    names = {
        profile.id: (profile.user.nickname if profile.user and profile.user.nickname else "Jugador")
        for profile in PlayerProfile.query.filter_by(level=level).all()
    }
    stats = compute_week(level, season_matches, profiles, start, end, names)
    content = write_report_text(stats)

    report = WeeklyReport(
        season_id=season.id,
        level=level,
        week_start=start.date(),
        stats_json=json.dumps(stats, ensure_ascii=False),
        content_json=json.dumps(content, ensure_ascii=False),
    )
    db.session.add(report)

    # Aviso (y notificación en el móvil) a los jugadores del nivel, solo si hubo partidos.
    if stats["matches"] > 0:
        for profile_id in profiles:
            profile = PlayerProfile.query.get(profile_id)
            if profile and profile.user_id:
                create_notification(
                    user_id=profile.user_id,
                    title="Ya está la Crónica de la semana",
                    message=content.get("titular") or "MVP, el cohete y el Premio Botellín de tu nivel.",
                    notification_type="weekly_report",
                )

    db.session.commit()
    return report, True


@api.route("/weekly-report", methods=["GET"])
@jwt_required
def get_weekly_report():
    current_user = get_current_user()
    profile = get_current_profile()

    level = request.args.get("level") or (profile.level if profile else None)

    if not level or level not in report_levels():
        return jsonify({"msg": "Elige un nivel"}), 400

    if not current_user.is_admin and (not profile or profile.status != "approved"):
        return jsonify({"msg": "Tu perfil todavía no está aprobado"}), 403

    try:
        report, _ = build_weekly_report(level)
    except Exception as error:
        db.session.rollback()
        print(f"[crónica] Error: {error}")
        return jsonify({"msg": "No se pudo preparar la crónica. Inténtalo en un rato."}), 500

    return jsonify({"report": report.serialize(), "levels": report_levels()}), 200


@api.route("/tasks/weekly-report", methods=["POST"])
def run_weekly_report_task():
    """Cron de los lunes: prepara la crónica de cada nivel y avisa a sus jugadores."""
    secret = os.getenv("CRON_SECRET")

    if not secret or request.headers.get("X-Cron-Secret") != secret:
        return jsonify({"msg": "No autorizado"}), 401

    created = []
    for level in report_levels():
        report, is_new = build_weekly_report(level)
        if is_new:
            created.append(level)

    return jsonify({"msg": "Crónicas revisadas", "created": created}), 200


# =========================
# IA DEL JUGADOR: ENTRENADOR Y RESUMEN DE TEMPORADA
# =========================

def player_season_matches(profile_id, season_id):
    return Match.query.filter(
        Match.status == "confirmed",
        Match.season_id == season_id,
        or_(
            Match.team_a_player_1_id == profile_id,
            Match.team_a_player_2_id == profile_id,
            Match.team_b_player_1_id == profile_id,
            Match.team_b_player_2_id == profile_id,
        ),
    ).all()


def nickname_map(matches):
    ids = set()
    for m in matches:
        ids.update([m.team_a_player_1_id, m.team_a_player_2_id, m.team_b_player_1_id, m.team_b_player_2_id])
    ids.discard(None)
    if not ids:
        return {}
    return {
        p.id: (p.user.nickname if p.user and p.user.nickname else "Jugador")
        for p in PlayerProfile.query.filter(PlayerProfile.id.in_(ids)).all()
    }


def get_player_insight(profile, season, kind, build):
    """Devuelve (stats, content) guardados; los rehace si el jugador ha jugado más partidos."""
    import json

    matches = player_season_matches(profile.id, season.id)
    insight = PlayerInsight.query.filter_by(profile_id=profile.id, season_id=season.id, kind=kind).first()
    if insight and insight.matches_count == len(matches):
        return json.loads(insight.stats_json), json.loads(insight.content_json)

    stats, content = build(matches)
    if insight is None:
        insight = PlayerInsight(profile_id=profile.id, season_id=season.id, kind=kind)
        db.session.add(insight)
    insight.matches_count = len(matches)
    insight.stats_json = json.dumps(stats, ensure_ascii=False)
    insight.content_json = json.dumps(content, ensure_ascii=False)
    insight.created_at = datetime.utcnow()
    db.session.commit()
    return stats, content


def season_position(profile, season):
    """Posición en su nivel: la final si la temporada está cerrada, la actual si no."""
    if season.is_closed:
        snap = SeasonRankingSnapshot.query.filter_by(season_id=season.id, profile_id=profile.id).first()
        if not snap:
            return None, None, profile.level
        total = SeasonRankingSnapshot.query.filter_by(season_id=season.id, level=snap.level).count()
        return _level_position(season, snap), total, snap.level

    recalculate_ranking_internal(season.id)
    paid_ids = get_paid_profile_ids(season.id)
    same_level = sort_ranking([
        p for p in PlayerProfile.query.filter_by(status="approved", level=profile.level).all()
        if p.id in paid_ids and p.is_ranked()
    ])
    position = next((i for i, p in enumerate(same_level, start=1) if p.id == profile.id), None)
    return position, len(same_level), profile.level


def _level_position(season, snap):
    """Las fotos de fin de temporada guardan la posición general: se pasa a la de su nivel."""
    above = SeasonRankingSnapshot.query.filter(
        SeasonRankingSnapshot.season_id == season.id,
        SeasonRankingSnapshot.level == snap.level,
        SeasonRankingSnapshot.final_position < snap.final_position,
    ).count()
    return above + 1


def require_player():
    profile = get_current_profile()
    if not profile or profile.status != "approved":
        return None, (jsonify({"msg": "Tu perfil todavía no está aprobado"}), 403)
    return profile, None


@api.route("/me/coach", methods=["GET"])
@jwt_required
def get_my_coach():
    from api.insights import MIN_MATCHES_FOR_COACH, coach_text, player_stats

    profile, error = require_player()
    if error:
        return error

    season = assign_old_matches_to_active_season()
    played = len(player_season_matches(profile.id, season.id))
    if played < MIN_MATCHES_FOR_COACH:
        return jsonify({"enough": False, "played": played, "needed": MIN_MATCHES_FOR_COACH}), 200

    def build(matches):
        stats = player_stats(profile.id, matches, nickname_map(matches))
        return stats, coach_text(stats, f"{profile.id}-{season.id}-{len(matches)}")

    try:
        stats, content = get_player_insight(profile, season, "coach", build)
    except Exception as err:
        db.session.rollback()
        print(f"[entrenador] Error: {err}")
        return jsonify({"msg": "El míster está en el vestuario. Inténtalo en un rato."}), 500

    return jsonify({"enough": True, "played": played, "stats": stats, "content": content}), 200


@api.route("/me/wrapped", methods=["GET"])
@jwt_required
def get_my_wrapped():
    from api.insights import player_stats, season_title, wrapped_text

    profile, error = require_player()
    if error:
        return error

    active = assign_old_matches_to_active_season()
    seasons = [
        s for s in Season.query.order_by(Season.start_date.desc()).all()
        if player_season_matches(profile.id, s.id)
    ]
    options = [{"id": s.id, "name": s.name, "is_closed": bool(s.is_closed)} for s in seasons]

    season_id = request.args.get("season_id", type=int)
    season = next((s for s in seasons if s.id == season_id), None)
    if season is None:
        # Por defecto, la última temporada cerrada en la que jugó; si no hay, la actual.
        season = next((s for s in seasons if s.is_closed), None) or next(iter(seasons), None)
    if season is None:
        return jsonify({"seasons": [], "wrapped": None}), 200

    position, total, level = season_position(profile, season)

    def build(matches):
        stats = player_stats(profile.id, matches, nickname_map(matches))
        title = season_title(stats)
        content = wrapped_text(
            {**stats, "position": position, "total_in_level": total, "level": level},
            title, season.name, f"{profile.id}-{season.id}-{len(matches)}",
            ongoing=not season.is_closed,
        )
        content["title"] = title
        return stats, content

    try:
        stats, content = get_player_insight(profile, season, "wrapped", build)
    except Exception as err:
        db.session.rollback()
        print(f"[temporada] Error: {err}")
        return jsonify({"msg": "No se pudo preparar tu tarjeta. Inténtalo en un rato."}), 500

    return jsonify({
        "seasons": options,
        "wrapped": {
            "season": {"id": season.id, "name": season.name, "is_closed": bool(season.is_closed),
                       "is_active": season.id == active.id},
            "nickname": stats["name"],
            "level": level,
            "position": position,
            "total": total,
            "stats": stats,
            "content": content,
        },
    }), 200
