import { useEffect, useState } from "react";
import { authFetch } from "../utils/authFetch";
import { notifyPendingChanged } from "../utils/pending";

export const formatEuros = (cents, language = "es") =>
  new Intl.NumberFormat(language === "es" ? "es-ES" : "en-IE", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format((cents || 0) / 100);
const formatDay = (iso, language) => {
  if (!iso) return "";
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(language === "es" ? "es-ES" : "en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
};

export const SeasonRegistrationCard = ({ t, language, onChange, compactWhenRegistered = true }) => {
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const tr = t.registration;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [method, setMethod] = useState("bizum");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const apply = (payload) => {
    setData(payload);
    onChange?.(payload);
  };

  const load = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams(window.location.search);
      const sessionId = params.get("session_id");
      if (params.get("payment") === "success" && sessionId) {
        const confirmed = await authFetch(
          `${backendUrl}/api/registration/confirm?session_id=${encodeURIComponent(sessionId)}`,
        ).catch(() => null);
        window.history.replaceState({}, "", window.location.pathname);
        if (confirmed) {
          apply(confirmed);
          if (confirmed.is_registered) setMessage(tr.paidOk);
          return;
        }
      } else if (params.get("payment") === "cancelled") {
        setError(tr.cardCancelled);
        window.history.replaceState({}, "", window.location.pathname);
      }

      const response = await authFetch(`${backendUrl}/api/registration`);
      if (response) apply(response);
    } catch (error) {
      console.error(error);
      setError(error.message || tr.loadError);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);
  const payWithCard = async () => {
    try {
      setBusy(true);
      setError("");
      setMessage("");
      const response = await authFetch(`${backendUrl}/api/registration/checkout`, {
        method: "POST",
      });

      if (response?.checkout_url) {
        window.location.href = response.checkout_url;
        return;
      }

      if (response?.is_registered) {
        apply(response);
        setMessage(tr.paidOk);
        notifyPendingChanged();
      }
    } catch (error) {
      console.error(error);
      setError(error.message || tr.cardError);
    } finally {
      setBusy(false);
    }
  };

  const requestManual = async () => {
    try {
      setBusy(true);
      setError("");
      setMessage("");
      const response = await authFetch(`${backendUrl}/api/registration/manual`, {
        method: "POST",
        body: JSON.stringify({ method }),
      });

      if (response) {
        apply(response);
        setShowManual(false);
        setMessage(tr.manualOk);
        notifyPendingChanged();
      }
    } catch (error) {
      console.error(error);
      setError(error.message || tr.manualError);
    } finally {
      setBusy(false);
    }
  };

  if (loading || !data) return null;
  const season = data.season || {};
  const price = formatEuros(data.price_cents, language);
  const endDay = formatDay(season.end_date, language);
  const startDay = formatDay(season.start_date, language);
  const registration = data.registration;
  const methodLabels = {
    card: tr.methodCard,
    bizum: tr.methodBizum,
    transfer: tr.methodTransfer,
    cash: tr.methodCash,
  };

  if (data.is_registered && compactWhenRegistered) {
    return (
      <div className="sr-registered">
        <span className="sr-check" aria-hidden="true">
          ✓
        </span>
        <span>
          <strong>{tr.registeredIn.replace("{season}", season.name)}</strong>
          {endDay && <small>{tr.until.replace("{date}", endDay)}</small>}
        </span>
        {message && <em className="sr-flash">{message}</em>}
      </div>
    );
  }

  const isPending = registration?.status === "pending";
  return (
    <section className={`sr-card ${isPending ? "is-pending" : ""}`} aria-labelledby="sr-title">
      <div className="sr-top">
        <div>
          <span className="sr-kicker">{isPending ? tr.pendingKicker : tr.kicker}</span>
          <h2 id="sr-title">
            {isPending ? tr.pendingTitle : tr.title.replace("{season}", season.name)}
          </h2>
        </div>
        <div className="sr-price">
          <strong>{price}</strong>
          <span>{tr.perSeason}</span>
        </div>
      </div>
      {message && <div className="success-message">{message}</div>}
      {error && <div className="error-message">{error}</div>}
      {isPending ? (
        <>
          <p className="sr-text">
            {registration.method
              ? tr.pendingWithMethod.replace("{method}", methodLabels[registration.method])
              : tr.pendingText}
          </p>
          <p className="sr-instructions">{data.manual_instructions}</p>
          {data.card_enabled && (
            <button type="button" className="sr-btn primary" onClick={payWithCard} disabled={busy}>
              {busy ? tr.redirecting : tr.payCardInstead.replace("{price}", price)}
            </button>
          )}
        </>
      ) : (
        <>
          <ul className="sr-benefits">
            <li>{tr.benefitRanking}</li>
            <li>{tr.benefitPlay}</li>
            {startDay && endDay && (
              <li>{tr.benefitDates.replace("{start}", startDay).replace("{end}", endDay)}</li>
            )}
          </ul>
          {!showManual ? (
            <div className="sr-actions">
              {data.card_enabled && (
                <button
                  type="button"
                  className="sr-btn primary"
                  onClick={payWithCard}
                  disabled={busy}
                >
                  {busy ? tr.redirecting : tr.payCard.replace("{price}", price)}
                </button>
              )}
              <button
                type="button"
                className={`sr-btn ${data.card_enabled ? "ghost" : "primary"}`}
                onClick={() => setShowManual(true)}
                disabled={busy}
              >
                {tr.payManual}
              </button>
            </div>
          ) : (
            <div className="sr-manual">
              <p className="sr-text">{tr.manualHow}</p>
              <div className="sr-methods" role="radiogroup" aria-label={tr.manualHow}>
                {["bizum", "transfer", "cash"].map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={method === value}
                    className={method === value ? "active" : ""}
                    onClick={() => setMethod(value)}
                  >
                    {methodLabels[value]}
                  </button>
                ))}
              </div>
              <p className="sr-instructions">{data.manual_instructions}</p>
              <div className="sr-actions">
                <button
                  type="button"
                  className="sr-btn ghost"
                  onClick={() => setShowManual(false)}
                  disabled={busy}
                >
                  {tr.back}
                </button>
                <button
                  type="button"
                  className="sr-btn primary"
                  onClick={requestManual}
                  disabled={busy}
                >
                  {busy ? tr.sending : tr.notifyAdmin}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};
