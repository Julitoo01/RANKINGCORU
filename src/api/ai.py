"""
Llamada mínima a la API de Claude (sin SDK) que devuelve un JSON.

Se usa en la Crónica de la semana, el entrenador del perfil y el resumen de temporada.
Si no hay ANTHROPIC_API_KEY o algo falla, devuelve None y cada función usa sus frases
preparadas: la IA nunca debe romper nada.
"""
import json
import os
import re
import urllib.request

ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"
DEFAULT_MODEL = "claude-sonnet-5-5"


def ai_enabled():
    return bool(os.getenv("ANTHROPIC_API_KEY"))


def ask_claude_json(prompt, needed_keys, max_tokens=900, tag="ia"):
    key = os.getenv("ANTHROPIC_API_KEY")
    if not key:
        return None
    body = json.dumps({
        "model": os.getenv("ANTHROPIC_MODEL") or DEFAULT_MODEL,
        "max_tokens": max_tokens,
        "messages": [{"role": "user", "content": prompt}],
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
        if not isinstance(content, dict) or not set(needed_keys).issubset(content):
            return None
        return content
    except Exception as error:
        print(f"[{tag}] Claude no respondió bien, se usan las frases preparadas: {error}")
        return None
