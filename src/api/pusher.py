"""
Notificaciones en el móvil (Web Push).

Funcionan en Android (Chrome) y en iPhone con la web instalada como app
(iOS 16.4 o superior). Para activarlas hacen falta las claves VAPID:

    flask generate-vapid-keys

y poner VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY y VAPID_SUBJECT en el entorno.
Sin claves (o sin la librería pywebpush) simplemente no se envían.
"""
import json
import os
import threading

from flask import current_app

# Avisos que NO se mandan al móvil (poco importantes).
SKIP_TYPES = {"open_match_joined"}

# Pantalla que se abre al tocar la notificación.
URL_BY_TYPE = {
    "open_match_created": "/open-matches",
    "open_match_closed": "/open-matches",
    "open_match_reopened": "/open-matches",
    "open_match_changed": "/open-matches",
    "waitlist_promoted": "/open-matches",
    "match_validation_pending": "/matches",
    "match_validation_rejected": "/matches",
    "match_result_reminder": "/matches",
    "match_validated": "/ranking",
    "registration_paid": "/profile",
    "weekly_report": "/cronica",
    "season_wrapped": "/temporada",
}


def is_configured():
    if not (os.getenv("VAPID_PUBLIC_KEY") and os.getenv("VAPID_PRIVATE_KEY")):
        return False
    try:
        import pywebpush  # noqa: F401
    except ImportError:
        return False
    return True


def _send_all(app, subscriptions, payload):
    from pywebpush import WebPushException, webpush

    from api.models import PushSubscription, db

    expired = []
    claims = {"sub": os.getenv("VAPID_SUBJECT") or "mailto:admin@fueradepista.app"}

    for sub in subscriptions:
        try:
            webpush(
                subscription_info={
                    "endpoint": sub["endpoint"],
                    "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]},
                },
                data=payload,
                vapid_private_key=os.getenv("VAPID_PRIVATE_KEY"),
                vapid_claims=dict(claims),
                ttl=60 * 60 * 24,
            )
        except WebPushException as error:
            status = getattr(error.response, "status_code", None)
            # 404/410: ese móvil ya no existe o quitó el permiso.
            if status in (404, 410):
                expired.append(sub["endpoint"])
            else:
                print(f"[push] Error enviando notificación: {error}")
        except Exception as error:  # nunca debe romper nada
            print(f"[push] Error enviando notificación: {error}")

    if expired:
        with app.app_context():
            PushSubscription.query.filter(PushSubscription.endpoint.in_(expired)).delete(
                synchronize_session=False
            )
            db.session.commit()


def send_push(user_id, title, message, notification_type, open_match_id=None):
    """Manda la notificación a todos los móviles del jugador, en segundo plano."""
    if notification_type in SKIP_TYPES or not is_configured():
        return

    from api.models import PushSubscription

    subscriptions = [
        {"endpoint": sub.endpoint, "p256dh": sub.p256dh, "auth": sub.auth}
        for sub in PushSubscription.query.filter_by(user_id=user_id).all()
    ]

    if not subscriptions:
        return

    payload = json.dumps(
        {
            "title": title,
            "body": message,
            "url": URL_BY_TYPE.get(notification_type, "/ranking"),
            "tag": f"{notification_type}-{open_match_id or ''}",
        }
    )

    app = current_app._get_current_object()
    threading.Thread(target=_send_all, args=(app, subscriptions, payload), daemon=True).start()
