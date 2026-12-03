"""
Pago de la inscripción con tarjeta usando Stripe Checkout.

Se habla con la API de Stripe directamente (sin librería extra).
Variables de entorno:
    STRIPE_SECRET_KEY  clave secreta (sk_test_... o sk_live_...)
    FRONTEND_URL       dirección de la web, para volver tras pagar

Si STRIPE_SECRET_KEY no está configurada, el pago con tarjeta se oculta y
solo queda el pago manual (Bizum, transferencia o en mano).
"""

import json
import os
import urllib.error
import urllib.parse
import urllib.request

STRIPE_API = "https://api.stripe.com/v1"


class PaymentError(Exception):
    pass


def card_enabled():
    return bool(os.getenv("STRIPE_SECRET_KEY"))


def _request(method, path, params=None):
    key = os.getenv("STRIPE_SECRET_KEY")
    if not key:
        raise PaymentError("El pago con tarjeta no está configurado")

    data = urllib.parse.urlencode(params or {}).encode() if method == "POST" else None
    url = f"{STRIPE_API}{path}"
    if method == "GET" and params:
        url = f"{url}?{urllib.parse.urlencode(params)}"

    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Authorization", f"Bearer {key}")

    try:
        with urllib.request.urlopen(req, timeout=20) as response:
            return json.loads(response.read().decode())
    except urllib.error.HTTPError as error:
        try:
            detail = json.loads(error.read().decode()).get("error", {}).get("message")
        except Exception:
            detail = None
        raise PaymentError(detail or "No se pudo conectar con el sistema de pago")
    except urllib.error.URLError:
        raise PaymentError("No se pudo conectar con el sistema de pago")


def create_checkout_session(season, profile, email):
    frontend_url = (os.getenv("FRONTEND_URL") or "").rstrip("/")
    if not frontend_url:
        raise PaymentError("Falta configurar FRONTEND_URL en el servidor")

    return _request(
        "POST",
        "/checkout/sessions",
        {
            "mode": "payment",
            "customer_email": email or "",
            "line_items[0][quantity]": 1,
            "line_items[0][price_data][currency]": "eur",
            "line_items[0][price_data][unit_amount]": season.price_cents,
            "line_items[0][price_data][product_data][name]": f"Inscripción {season.name}",
            "metadata[season_id]": season.id,
            "metadata[profile_id]": profile.id,
            "success_url": f"{frontend_url}/profile?payment=success&session_id={{CHECKOUT_SESSION_ID}}",
            "cancel_url": f"{frontend_url}/profile?payment=cancelled",
        },
    )


def get_checkout_session(session_id):
    return _request("GET", f"/checkout/sessions/{urllib.parse.quote(session_id)}")
