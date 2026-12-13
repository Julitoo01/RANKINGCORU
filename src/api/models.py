from flask_sqlalchemy import SQLAlchemy
from datetime import datetime

db = SQLAlchemy()

# Partidos mínimos para que el porcentaje de victorias cuente en el ranking.
# Con menos, el jugador aparece como "incompleto" al final del ranking.
MIN_MATCHES_TO_RANK = 7

# Precio de la inscripción por temporada (en céntimos).
SEASON_PRICE_CENTS = 4000



class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.Integer, primary_key=True)

    name = db.Column(db.String(120), nullable=False)
    last_name = db.Column(db.String(120), nullable=False)
    nickname = db.Column(db.String(80), unique=True, nullable=False)

    email = db.Column(db.String(120), unique=True, nullable=False)
    password_hash = db.Column(db.String(255), nullable=False)

    phone = db.Column(db.String(30), nullable=False)
    instagram = db.Column(db.String(120), nullable=True)

    profile_image = db.Column(db.Text, nullable=True)

    is_admin = db.Column(db.Boolean, default=False)

    terms_accepted = db.Column(db.Boolean, default=False)
    terms_accepted_at = db.Column(db.DateTime, nullable=True)

    privacy_accepted = db.Column(db.Boolean, default=False)
    privacy_accepted_at = db.Column(db.DateTime, nullable=True)

    # El jugador puede desactivar los avisos por email desde su perfil.
    email_notifications = db.Column(
        db.Boolean, default=True, nullable=False, server_default=db.true()
    )

    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    profile = db.relationship(
        "PlayerProfile",
        back_populates="user",
        uselist=False,
        cascade="all, delete-orphan",
    )

    def serialize(self):
        return {
            "id": self.id,
            "name": self.name,
            "last_name": self.last_name,
            "nickname": self.nickname,
            "email": self.email,
            "phone": self.phone,
            "instagram": self.instagram,
            "profile_image": self.profile_image,
            "is_admin": self.is_admin,
            "email_notifications": self.email_notifications is not False,
            "terms_accepted": self.terms_accepted,
            "terms_accepted_at": (
                self.terms_accepted_at.isoformat() if self.terms_accepted_at else None
            ),
            "privacy_accepted": self.privacy_accepted,
            "privacy_accepted_at": (
                self.privacy_accepted_at.isoformat() if self.privacy_accepted_at else None
            ),
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "profile": self.profile.serialize() if self.profile else None,
        }


class PlayerProfile(db.Model):
    __tablename__ = "player_profiles"

    id = db.Column(db.Integer, primary_key=True)

    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)

    level = db.Column(db.String(50), nullable=False)
    position = db.Column(db.String(50), nullable=False)

    status = db.Column(db.String(50), default="pending")

    matches_played = db.Column(db.Integer, default=0)
    wins = db.Column(db.Integer, default=0)
    losses = db.Column(db.Integer, default=0)
    points = db.Column(db.Integer, default=0)

    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    user = db.relationship("User", back_populates="profile")

    def win_percentage(self):
        if self.matches_played == 0:
            return 0
        return round((self.wins / self.matches_played) * 100)

    def is_ranked(self):
        return (self.matches_played or 0) >= MIN_MATCHES_TO_RANK


    def serialize(self):
        return {
            "id": self.id,
            "user_id": self.user_id,
            "name": self.user.name if self.user else None,
            "last_name": self.user.last_name if self.user else None,
            "nickname": self.user.nickname if self.user else None,
            "email": self.user.email if self.user else None,
            "phone": self.user.phone if self.user else None,
            "instagram": self.user.instagram if self.user else None,
            "profile_image": self.user.profile_image if self.user else None,
            "level": self.level,
            "position": self.position,
            "status": self.status,
            "matches_played": self.matches_played,
            "wins": self.wins,
            "losses": self.losses,
            "points": self.points,
            "win_percentage": self.win_percentage(),
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "is_ranked": self.is_ranked(),
            "min_matches_to_rank": MIN_MATCHES_TO_RANK,
            "matches_to_rank": max(0, MIN_MATCHES_TO_RANK - (self.matches_played or 0)),
        }

    def serialize_public(self):
        """Lo que ven los demás jugadores: sin email ni teléfono."""
        data = self.serialize()
        data.pop("email", None)
        data.pop("phone", None)
        return data


class Season(db.Model):
    __tablename__ = "seasons"

    id = db.Column(db.Integer, primary_key=True)

    name = db.Column(db.String(120), nullable=False)
    start_date = db.Column(db.DateTime, nullable=True)
    end_date = db.Column(db.DateTime, nullable=True)

    is_active = db.Column(db.Boolean, default=False)
    is_closed = db.Column(db.Boolean, default=False)

    price_cents = db.Column(
        db.Integer,
        default=SEASON_PRICE_CENTS,
        nullable=False,
        server_default=str(SEASON_PRICE_CENTS),
    )

    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    closed_at = db.Column(db.DateTime, nullable=True)

    matches = db.relationship("Match", back_populates="season")

    snapshots = db.relationship(
        "SeasonRankingSnapshot",
        back_populates="season",
        cascade="all, delete-orphan",
    )

    def serialize(self):
        return {
            "id": self.id,
            "name": self.name,
            "start_date": self.start_date.isoformat() if self.start_date else None,
            "end_date": self.end_date.isoformat() if self.end_date else None,
            "is_active": self.is_active,
            "is_closed": self.is_closed,
            "price_cents": self.price_cents,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "closed_at": self.closed_at.isoformat() if self.closed_at else None,
        }


class SeasonRegistration(db.Model):
    """Inscripción (y pago) de un jugador en una temporada."""

    __tablename__ = "season_registrations"
    __table_args__ = (
        db.UniqueConstraint(
            "season_id", "profile_id", name="uq_registration_season_profile"
        ),
    )

    id = db.Column(db.Integer, primary_key=True)

    season_id = db.Column(db.Integer, db.ForeignKey("seasons.id"), nullable=False)
    profile_id = db.Column(
        db.Integer, db.ForeignKey("player_profiles.id"), nullable=False
    )

    # pending = apuntado, esperando el pago · paid = inscrito
    status = db.Column(db.String(20), default="pending", nullable=False)
    # card · bizum · cash · transfer
    method = db.Column(db.String(20), nullable=True)
    amount_cents = db.Column(db.Integer, default=0)

    stripe_session_id = db.Column(db.String(255), nullable=True)

    paid_at = db.Column(db.DateTime, nullable=True)
    marked_paid_by_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=True)

    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    season = db.relationship("Season", foreign_keys=[season_id])
    profile = db.relationship("PlayerProfile", foreign_keys=[profile_id])

    def serialize(self):
        return {
            "id": self.id,
            "season_id": self.season_id,
            "profile_id": self.profile_id,
            "status": self.status,
            "method": self.method,
            "amount_cents": self.amount_cents or 0,
            "paid_at": self.paid_at.isoformat() if self.paid_at else None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class Match(db.Model):
    __tablename__ = "matches"

    id = db.Column(db.Integer, primary_key=True)

    season_id = db.Column(db.Integer, db.ForeignKey("seasons.id"), nullable=True)

    level = db.Column(db.String(50), nullable=False)

    team_a_player_1_id = db.Column(
        db.Integer, db.ForeignKey("player_profiles.id"), nullable=False
    )
    team_a_player_2_id = db.Column(
        db.Integer, db.ForeignKey("player_profiles.id"), nullable=False
    )
    team_b_player_1_id = db.Column(
        db.Integer, db.ForeignKey("player_profiles.id"), nullable=False
    )
    team_b_player_2_id = db.Column(
        db.Integer, db.ForeignKey("player_profiles.id"), nullable=False
    )

    score = db.Column(db.String(100), nullable=False)
    winner_team = db.Column(db.String(1), nullable=False)

    club = db.Column(db.String(120), nullable=True)
    played_at = db.Column(db.DateTime, nullable=False)

    status = db.Column(db.String(50), default="pending")

    submitted_by_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)

    submitted_by_profile_id = db.Column(
        db.Integer, db.ForeignKey("player_profiles.id"), nullable=True
    )

    confirmed_by_profile_id = db.Column(
        db.Integer, db.ForeignKey("player_profiles.id"), nullable=True
    )

    rejected_by_profile_id = db.Column(
        db.Integer, db.ForeignKey("player_profiles.id"), nullable=True
    )

    confirmed_at = db.Column(db.DateTime, nullable=True)
    rejected_at = db.Column(db.DateTime, nullable=True)

    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    season = db.relationship("Season", back_populates="matches")

    team_a_player_1 = db.relationship(
        "PlayerProfile", foreign_keys=[team_a_player_1_id]
    )
    team_a_player_2 = db.relationship(
        "PlayerProfile", foreign_keys=[team_a_player_2_id]
    )
    team_b_player_1 = db.relationship(
        "PlayerProfile", foreign_keys=[team_b_player_1_id]
    )
    team_b_player_2 = db.relationship(
        "PlayerProfile", foreign_keys=[team_b_player_2_id]
    )

    submitted_by = db.relationship("User", foreign_keys=[submitted_by_id])

    submitted_by_profile = db.relationship(
        "PlayerProfile", foreign_keys=[submitted_by_profile_id]
    )

    confirmed_by_profile = db.relationship(
        "PlayerProfile", foreign_keys=[confirmed_by_profile_id]
    )

    rejected_by_profile = db.relationship(
        "PlayerProfile", foreign_keys=[rejected_by_profile_id]
    )

    def serialize(self):
        return {
            "id": self.id,
            "season_id": self.season_id,
            "season": self.season.name if self.season else None,
            "level": self.level,
            "team_a": [
                self.team_a_player_1.serialize_public(),
                self.team_a_player_2.serialize_public(),
            ],
            "team_b": [
                self.team_b_player_1.serialize_public(),
                self.team_b_player_2.serialize_public(),
            ],
            "score": self.score,
            "winner_team": self.winner_team,
            "club": self.club,
            "played_at": self.played_at.isoformat() if self.played_at else None,
            "status": self.status,
            "submitted_by": self.submitted_by.nickname if self.submitted_by else None,
            "submitted_by_profile_id": self.submitted_by_profile_id,
            "submitted_by_profile": (
                self.submitted_by_profile.serialize_public()
                if self.submitted_by_profile
                else None
            ),
            "confirmed_by_profile_id": self.confirmed_by_profile_id,
            "confirmed_by_profile": (
                self.confirmed_by_profile.serialize_public()
                if self.confirmed_by_profile
                else None
            ),
            "rejected_by_profile_id": self.rejected_by_profile_id,
            "rejected_by_profile": (
                self.rejected_by_profile.serialize_public()
                if self.rejected_by_profile
                else None
            ),
            "confirmed_at": self.confirmed_at.isoformat()
            if self.confirmed_at
            else None,
            "rejected_at": self.rejected_at.isoformat() if self.rejected_at else None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class SeasonRankingSnapshot(db.Model):
    __tablename__ = "season_ranking_snapshots"

    id = db.Column(db.Integer, primary_key=True)

    season_id = db.Column(db.Integer, db.ForeignKey("seasons.id"), nullable=False)
    profile_id = db.Column(db.Integer, db.ForeignKey("player_profiles.id"), nullable=True)

    final_position = db.Column(db.Integer, nullable=False)

    nickname = db.Column(db.String(80), nullable=False)
    name = db.Column(db.String(120), nullable=True)
    last_name = db.Column(db.String(120), nullable=True)

    level = db.Column(db.String(50), nullable=False)
    player_position = db.Column(db.String(50), nullable=False)

    matches_played = db.Column(db.Integer, default=0)
    wins = db.Column(db.Integer, default=0)
    losses = db.Column(db.Integer, default=0)
    points = db.Column(db.Integer, default=0)
    win_percentage = db.Column(db.Integer, default=0)

    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    season = db.relationship("Season", back_populates="snapshots")
    profile = db.relationship("PlayerProfile", foreign_keys=[profile_id])

    def serialize(self):
        return {
            "id": self.id,
            "season_id": self.season_id,
            "profile_id": self.profile_id,
            "final_position": self.final_position,
            "nickname": self.nickname,
            "name": self.name,
            "last_name": self.last_name,
            "level": self.level,
            "position": self.player_position,
            "matches_played": self.matches_played,
            "wins": self.wins,
            "losses": self.losses,
            "points": self.points,
            "win_percentage": self.win_percentage,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "is_ranked": (self.matches_played or 0) >= MIN_MATCHES_TO_RANK,
            "min_matches_to_rank": MIN_MATCHES_TO_RANK,
        }


class Rules(db.Model):
    __tablename__ = "rules"

    id = db.Column(db.Integer, primary_key=True)

    title = db.Column(db.String(200), nullable=False)
    content = db.Column(db.Text, nullable=False)

    updated_at = db.Column(
        db.DateTime,
        default=datetime.utcnow,
        onupdate=datetime.utcnow,
    )

    updated_by_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=True)

    updated_by = db.relationship("User", foreign_keys=[updated_by_id])

    def serialize(self):
        return {
            "id": self.id,
            "title": self.title,
            "content": self.content,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
            "updated_by": self.updated_by.nickname if self.updated_by else None,
        }


class OpenMatch(db.Model):
    __tablename__ = "open_matches"

    id = db.Column(db.Integer, primary_key=True)

    level = db.Column(db.String(50), nullable=False)
    club = db.Column(db.String(120), nullable=False)

    match_date = db.Column(db.Date, nullable=False)
    match_time = db.Column(db.Time, nullable=False)

    max_players = db.Column(db.Integer, default=4)

    status = db.Column(db.String(50), default="open")
    # open = abierto
    # closed = completo y parejas creadas
    # cancelled = cancelado por admin

    description = db.Column(db.Text, nullable=True)

    created_by_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)

    team_a_player_1_id = db.Column(
        db.Integer, db.ForeignKey("player_profiles.id"), nullable=True
    )
    team_a_player_2_id = db.Column(
        db.Integer, db.ForeignKey("player_profiles.id"), nullable=True
    )
    team_b_player_1_id = db.Column(
        db.Integer, db.ForeignKey("player_profiles.id"), nullable=True
    )
    team_b_player_2_id = db.Column(
        db.Integer, db.ForeignKey("player_profiles.id"), nullable=True
    )

    result_match_id = db.Column(
        db.Integer, db.ForeignKey("matches.id"), nullable=True
    )

    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    closed_at = db.Column(db.DateTime, nullable=True)
    # Cuándo se avisó a los jugadores de que suban el resultado (una sola vez).
    result_reminder_sent_at = db.Column(db.DateTime, nullable=True)

    created_by = db.relationship("User", foreign_keys=[created_by_id])

    players = db.relationship(
        "OpenMatchPlayer",
        back_populates="open_match",
        cascade="all, delete-orphan",
    )

    # Lista de espera (por orden de llegada) cuando el partido está completo.
    waitlist = db.relationship(
        "OpenMatchWaitlist",
        back_populates="open_match",
        cascade="all, delete-orphan",
        order_by="OpenMatchWaitlist.created_at",
    )

    team_a_player_1 = db.relationship(
        "PlayerProfile", foreign_keys=[team_a_player_1_id]
    )
    team_a_player_2 = db.relationship(
        "PlayerProfile", foreign_keys=[team_a_player_2_id]
    )
    team_b_player_1 = db.relationship(
        "PlayerProfile", foreign_keys=[team_b_player_1_id]
    )
    team_b_player_2 = db.relationship(
        "PlayerProfile", foreign_keys=[team_b_player_2_id]
    )

    result_match = db.relationship("Match", foreign_keys=[result_match_id])

    def serialize(self, viewer=None):
        # Mientras el partido está abierto no se ve quién se ha apuntado (solo
        # cuántos), para que nadie se eche atrás según quién juegue. Cada
        # jugador se ve a sí mismo, y el admin lo ve todo.
        players_hidden = self.status == "open" and not (viewer and viewer.is_admin)
        viewer_profile_id = (
            viewer.profile.id if viewer and getattr(viewer, "profile", None) else None
        )
        visible_players = [
            player
            for player in (self.players or [])
            if not players_hidden or player.player_profile_id == viewer_profile_id
        ]

        return {
            "id": self.id,
            "level": self.level,
            "club": self.club,
            "match_date": self.match_date.isoformat() if self.match_date else None,
            "match_time": self.match_time.strftime("%H:%M") if self.match_time else None,
            "max_players": self.max_players,
            "status": self.status,
            "description": self.description,
            "created_by": self.created_by.nickname if self.created_by else None,
            "players_count": len(self.players) if self.players else 0,
            "players": [player.serialize() for player in visible_players],
            "players_hidden": players_hidden,
            "waitlist_count": len(self.waitlist or []),
            "my_waitlist_position": next(
                (
                    index + 1
                    for index, item in enumerate(self.waitlist or [])
                    if viewer_profile_id and item.player_profile_id == viewer_profile_id
                ),
                None,
            ),
            "team_a": [
                self.team_a_player_1.serialize_public() if self.team_a_player_1 else None,
                self.team_a_player_2.serialize_public() if self.team_a_player_2 else None,
            ],
            "team_b": [
                self.team_b_player_1.serialize_public() if self.team_b_player_1 else None,
                self.team_b_player_2.serialize_public() if self.team_b_player_2 else None,
            ],
            "result_match_id": self.result_match_id,
            "has_result": self.result_match_id is not None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "closed_at": self.closed_at.isoformat() if self.closed_at else None,
        }


class OpenMatchPlayer(db.Model):
    __tablename__ = "open_match_players"

    id = db.Column(db.Integer, primary_key=True)

    open_match_id = db.Column(
        db.Integer, db.ForeignKey("open_matches.id"), nullable=False
    )

    player_profile_id = db.Column(
        db.Integer, db.ForeignKey("player_profiles.id"), nullable=False
    )

    joined_at = db.Column(db.DateTime, default=datetime.utcnow)

    open_match = db.relationship("OpenMatch", back_populates="players")
    player_profile = db.relationship("PlayerProfile", foreign_keys=[player_profile_id])

    def serialize(self):
        return {
            "id": self.id,
            "open_match_id": self.open_match_id,
            "player_profile_id": self.player_profile_id,
            "player": self.player_profile.serialize_public() if self.player_profile else None,
            "joined_at": self.joined_at.isoformat() if self.joined_at else None,
        }


class OpenMatchWaitlist(db.Model):
    __tablename__ = "open_match_waitlist"
    __table_args__ = (
        db.UniqueConstraint("open_match_id", "player_profile_id", name="uq_waitlist_player"),
    )

    id = db.Column(db.Integer, primary_key=True)
    open_match_id = db.Column(db.Integer, db.ForeignKey("open_matches.id"), nullable=False)
    player_profile_id = db.Column(
        db.Integer, db.ForeignKey("player_profiles.id"), nullable=False
    )
    created_at = db.Column(db.DateTime, default=datetime.utcnow, nullable=False)

    open_match = db.relationship("OpenMatch", back_populates="waitlist")
    player_profile = db.relationship("PlayerProfile", foreign_keys=[player_profile_id])


class PushSubscription(db.Model):
    """Un móvil o navegador donde el jugador ha activado las notificaciones."""

    __tablename__ = "push_subscriptions"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    endpoint = db.Column(db.Text, nullable=False, unique=True)
    p256dh = db.Column(db.String(255), nullable=False)
    auth = db.Column(db.String(255), nullable=False)
    user_agent = db.Column(db.String(255), nullable=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow, nullable=False)

    user = db.relationship("User", foreign_keys=[user_id])


class WeeklyReport(db.Model):
    """La Crónica de la semana de un nivel (datos + texto con humor)."""

    __tablename__ = "weekly_reports"
    __table_args__ = (db.UniqueConstraint("level", "week_start", name="uq_weekly_report"),)

    id = db.Column(db.Integer, primary_key=True)
    season_id = db.Column(db.Integer, db.ForeignKey("seasons.id"), nullable=True)
    level = db.Column(db.String(50), nullable=False)
    week_start = db.Column(db.Date, nullable=False)
    stats_json = db.Column(db.Text, nullable=False)
    content_json = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow, nullable=False)

    def serialize(self):
        import json

        return {
            "id": self.id,
            "level": self.level,
            "week_start": self.week_start.isoformat() if self.week_start else None,
            "stats": json.loads(self.stats_json or "{}"),
            "content": json.loads(self.content_json or "{}"),
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class PlayerInsight(db.Model):
    """Texto de IA de un jugador en una temporada: «coach» (perfil) o «wrapped» (tarjeta).
    Se rehace solo cuando cambia su número de partidos."""

    __tablename__ = "player_insights"
    __table_args__ = (
        db.UniqueConstraint("profile_id", "season_id", "kind", name="uq_player_insight"),
    )

    id = db.Column(db.Integer, primary_key=True)
    profile_id = db.Column(db.Integer, db.ForeignKey("player_profiles.id"), nullable=False)
    season_id = db.Column(db.Integer, db.ForeignKey("seasons.id"), nullable=False)
    kind = db.Column(db.String(20), nullable=False)
    matches_count = db.Column(db.Integer, nullable=False, default=0)
    stats_json = db.Column(db.Text, nullable=False)
    content_json = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow, nullable=False)


class Notification(db.Model):
    __tablename__ = "notifications"

    id = db.Column(db.Integer, primary_key=True)

    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)

    title = db.Column(db.String(160), nullable=False)
    message = db.Column(db.Text, nullable=False)

    notification_type = db.Column(db.String(80), nullable=False)
    # open_match_created
    # open_match_joined
    # open_match_closed

    open_match_id = db.Column(
        db.Integer, db.ForeignKey("open_matches.id"), nullable=True
    )

    is_read = db.Column(db.Boolean, default=False)

    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    user = db.relationship("User", foreign_keys=[user_id])
    open_match = db.relationship("OpenMatch", foreign_keys=[open_match_id])

    def serialize(self):
        return {
            "id": self.id,
            "user_id": self.user_id,
            "title": self.title,
            "message": self.message,
            "notification_type": self.notification_type,
            "open_match_id": self.open_match_id,
            "is_read": self.is_read,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "open_match": self.open_match.serialize() if self.open_match else None,
        }