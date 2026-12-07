"""
Envío de emails de aviso por SMTP.

Solo se envían si están configuradas estas variables de entorno:
    SMTP_HOST, SMTP_PORT (587 por defecto), SMTP_USER, SMTP_PASSWORD,
    MAIL_FROM (opcional, por defecto SMTP_USER) y FRONTEND_URL.

Si no están configuradas, los avisos siguen apareciendo dentro de la web
y simplemente no se manda el email.
"""

import os
import smtplib
import ssl
import threading
from email.message import EmailMessage
from html import escape

# Tipos de aviso que además se mandan por email: (texto del botón, ruta)
EMAIL_TYPES = {
    "open_match_created": ("Ver partidos", "/open-matches"),
    "open_match_closed": ("Ver el partido", "/open-matches"),
    "match_validated": ("Ver ranking", "/ranking"),
    "match_result_reminder": ("Subir resultado", "/matches"),
    "waitlist_promoted": ("Ver el partido", "/open-matches"),
}


def is_configured():
    return bool(os.getenv("SMTP_HOST") and os.getenv("SMTP_USER"))


def build_email_html(name, title, message, notification_type):
    button, path = EMAIL_TYPES.get(
        notification_type, ("Abrir Fuera de Pista", "/notifications")
    )
    frontend_url = (os.getenv("FRONTEND_URL") or "").rstrip("/")
    link = f"{frontend_url}{path}" if frontend_url else path

    return f"""<div style="background:#f3f6fb;padding:18px 10px;font-family:Arial,Helvetica,sans-serif;color:#0b2145">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:18px;overflow:hidden">
    <div style="background:#06204e;color:#fff;padding:16px 22px;font-size:18px;font-weight:700">Fuera de Pista</div>
    <div style="padding:22px">
      <p style="margin:0 0 6px;color:#5b6779;font-size:14px">Hola {escape(name or "")},</p>
      <h1 style="margin:0 0 12px;font-size:21px;line-height:1.25">{escape(title)}</h1>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#33415a">{escape(message)}</p>
      <a href="{escape(link)}" style="display:inline-block;background:#06204e;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px">{escape(button)}</a>
    </div>
    <div style="padding:14px 22px;border-top:1px solid #e6ecf5;color:#7b8799;font-size:12px;line-height:1.5">
      Recibes este email porque juegas en el ranking de Fuera de Pista.
      Puedes desactivarlo en tu perfil, en Avisos por email.
    </div>
  </div>
</div>"""


def _send(to_email, subject, html, text):
    host = os.getenv("SMTP_HOST")
    port = int(os.getenv("SMTP_PORT", "587"))
    user = os.getenv("SMTP_USER")
    password = os.getenv("SMTP_PASSWORD", "")
    sender = os.getenv("MAIL_FROM") or user

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = sender
    msg["To"] = to_email
    msg.set_content(text)
    msg.add_alternative(html, subtype="html")

    try:
        if port == 465:
            with smtplib.SMTP_SSL(host, port, context=ssl.create_default_context(), timeout=15) as server:
                server.login(user, password)
                server.send_message(msg)
        else:
            with smtplib.SMTP(host, port, timeout=15) as server:
                server.starttls(context=ssl.create_default_context())
                server.login(user, password)
                server.send_message(msg)
    except Exception as error:  # un email fallido nunca debe romper la petición
        print(f"[mailer] No se pudo enviar el email a {to_email}: {error}")


def send_notification_email(user, title, message, notification_type):
    """Manda el aviso por email si el tipo lo merece y el jugador no lo ha desactivado."""
    if notification_type not in EMAIL_TYPES:
        return
    if not user or not user.email or user.email_notifications is False:
        return
    if not is_configured():
        return

    subject = f"{title} · Fuera de Pista"
    html = build_email_html(user.name, title, message, notification_type)
    text = f"Hola {user.name},\n\n{title}\n\n{message}\n\nFuera de Pista"

    # En segundo plano, para no hacer esperar al jugador.
    threading.Thread(
        target=_send, args=(user.email, subject, html, text), daemon=True
    ).start()
