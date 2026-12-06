import { useEffect, useState } from "react";
import { disablePush, enablePush, getPushState } from "../utils/push";

// Fila "Notificaciones en el móvil" para Yo → Cuenta (se activa por dispositivo).
export const PushToggleRow = ({ t }) => {
  const [state, setState] = useState("loading");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    getPushState()
      .then((value) => alive && setState(value))
      .catch(() => alive && setState("unsupported"));
    return () => {
      alive = false;
    };
  }, []);

  if (state === "loading" || state === "off-server") return null;

  const toggle = async () => {
    try {
      setSaving(true);
      setError("");
      setState(state === "on" ? await disablePush() : await enablePush());
    } catch (err) {
      console.error(err);
      setError(t.pushError);
    } finally {
      setSaving(false);
    }
  };

  const canToggle = state === "on" || state === "off";
  const help =
    {
      on: t.pushOnHelp,
      off: t.pushOffHelp,
      denied: t.pushDenied,
      "install-first": t.pushInstallFirst,
      unsupported: t.pushUnsupported,
    }[state] || "";

  return (
    <div className="pf-account-row pf-account-switch-row">
      <span className="pf-account-label">
        <span id="pf-push-label">{t.pushTitle}</span>
        <small>{error || help}</small>
      </span>
      {canToggle && (
        <button
          type="button"
          role="switch"
          aria-checked={state === "on"}
          aria-labelledby="pf-push-label"
          className={`pf-switch ${state === "on" ? "on" : ""}`}
          onClick={toggle}
          disabled={saving}
        >
          <span />
        </button>
      )}
    </div>
  );
};
