import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { authFetch } from "../utils/authFetch";
import { translations } from "../i18n/translations";
import {
  IconAlert,
  IconBell,
  IconCheck,
  IconEuro,
  IconPen,
  IconPlay,
  IconRanking,
  IconUsers,
} from "../components/icons";

const TYPES = {
  open_match_created: { icon: IconPlay, tone: "blue", to: "/open-matches" },
  open_match_joined: { icon: IconUsers, tone: "blue", to: "/open-matches" },
  open_match_closed: { icon: IconCheck, tone: "green", to: "/open-matches" },
  match_validation_pending: { icon: IconPen, tone: "amber", to: "/matches" },
  match_validated: { icon: IconRanking, tone: "green", to: "/profile" },
  match_validation_rejected: { icon: IconAlert, tone: "red", to: "/matches" },
  registration_paid: { icon: IconEuro, tone: "green", to: "/profile" },
};

const DEFAULT_TYPE = { icon: IconBell, tone: "blue", to: null };
export const Notifications = () => {
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const navigate = useNavigate();
  const [language, setLanguage] = useState(localStorage.getItem("language") || "es");
  const t = translations[language] || translations.es;
  const tn = t.notificationsCenter;
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const onLanguage = () => setLanguage(localStorage.getItem("language") || "es");
    window.addEventListener("languageChanged", onLanguage);
    return () => window.removeEventListener("languageChanged", onLanguage);
  }, []);
  const load = async () => {
    try {
      setLoading(true);
      setError("");
      const data = await authFetch(`${backendUrl}/api/notifications?all=1`);
      setItems(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error(error);
      setError(error.message || tn.loadError);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);
  const markAllRead = async () => {
    try {
      setBusy(true);
      await authFetch(`${backendUrl}/api/notifications/read-all`, { method: "PUT" });
      setItems((previous) => previous.map((item) => ({ ...item, is_read: true })));
      window.dispatchEvent(new Event("notificationsUpdated"));
    } catch (error) {
      console.error(error);
      setError(error.message || tn.updateError);
    } finally {
      setBusy(false);
    }
  };

  const openItem = async (item) => {
    const type = TYPES[item.notification_type] || DEFAULT_TYPE;
    if (!item.is_read) {
      setItems((previous) =>
        previous.map((other) => (other.id === item.id ? { ...other, is_read: true } : other)),
      );
      try {
        await authFetch(`${backendUrl}/api/notifications/${item.id}/read`, { method: "PUT" });
        window.dispatchEvent(new Event("notificationsUpdated"));
      } catch (error) {
        console.error(error);
      }
    }

    if (type.to) navigate(type.to);
  };

  const timeAgo = (iso) => {
    if (!iso) return "";
    const raw = String(iso);
    const date = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(raw) ? raw : `${raw}Z`);
    if (Number.isNaN(date.getTime())) return "";
    const seconds = Math.round((date.getTime() - Date.now()) / 1e3);
    const abs = Math.abs(seconds);
    const rtf = new Intl.RelativeTimeFormat(language === "es" ? "es" : "en", { numeric: "auto" });
    if (abs < 60) return tn.justNow;
    if (abs < 3600) return rtf.format(Math.round(seconds / 60), "minute");
    if (abs < 86400) return rtf.format(Math.round(seconds / 3600), "hour");
    if (abs < 7 * 86400) return rtf.format(Math.round(seconds / 86400), "day");
    return date.toLocaleDateString(language === "es" ? "es-ES" : "en-GB", {
      day: "numeric",
      month: "short",
    });
  };

  const unread = items.filter((item) => !item.is_read);
  const read = items.filter((item) => item.is_read);
  const renderItem = (item) => {
    const type = TYPES[item.notification_type] || DEFAULT_TYPE;
    const Icon = type.icon;
    return (
      <li key={item.id}>
        <button
          type="button"
          className={`nt-item ${item.is_read ? "" : "is-unread"}`}
          onClick={() => openItem(item)}
        >
          <span className={`nt-icon tone-${type.tone}`}>
            <Icon />
          </span>
          <span className="nt-body">
            <span className="nt-title-row">
              <strong>{item.title}</strong>
              <time>{timeAgo(item.created_at)}</time>
            </span>
            <span className="nt-message">{item.message}</span>
          </span>
          {!item.is_read && <span className="nt-dot" aria-label={tn.unread} />}
        </button>
      </li>
    );
  };

  return (
    <section className="rk-page nt-page">
      <header className="rk-header">
        <div className="rk-title">
          <h1>{tn.title}</h1>
          {!loading && (
            <p>
              {unread.length === 0
                ? tn.allRead
                : unread.length === 1
                  ? tn.oneUnread
                  : tn.nUnread.replace("{n}", unread.length)}
            </p>
          )}
        </div>
        {unread.length > 0 && (
          <button type="button" className="pd-btn ghost" onClick={markAllRead} disabled={busy}>
            {tn.markAllRead}
          </button>
        )}
      </header>
      {error && <div className="error-message">{error}</div>}
      {loading && <p className="rk-state">{tn.loading}</p>}
      {!loading && items.length === 0 && (
        <div className="rk-state rk-empty">
          <strong>{tn.emptyTitle}</strong>
          <p>{tn.emptyText}</p>
        </div>
      )}
      {!loading && unread.length > 0 && (
        <section className="nt-group" aria-labelledby="nt-new">
          <h2 id="nt-new">{tn.newTitle}</h2>
          <ul className="nt-list">{unread.map(renderItem)}</ul>
        </section>
      )}
      {!loading && read.length > 0 && (
        <section className="nt-group" aria-labelledby="nt-old">
          <h2 id="nt-old">{tn.earlierTitle}</h2>
          <ul className="nt-list">{read.map(renderItem)}</ul>
        </section>
      )}
    </section>
  );
};
