import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { authFetch } from "../utils/authFetch";
import { translations } from "../i18n/translations";
import { loadPending } from "../utils/pending";
import { IconAdmin, IconMatches, IconPlay, IconRanking } from "./icons";

const readJSON = (key) => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw === "undefined") return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export const Navbar = () => {
  const location = useLocation();
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const storedToken = localStorage.getItem("token");
  const user = readJSON("user");
  const profile = readJSON("profile") || user?.profile || null;
  const [notificationsCount, setNotificationsCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [needsRegistration, setNeedsRegistration] = useState(false);
  const [language, setLanguage] = useState(localStorage.getItem("language") || "es");
  const requestRef = useRef(0);
  const t = translations[language] || translations.es;
  const isLogged = Boolean(storedToken) && Boolean(user);
  const isAdmin = user?.is_admin === true;
  const profileId = profile?.status === "approved" ? profile.id : null;
  const loadCounts = async () => {
    const requestId = ++requestRef.current;
    if (!isLogged) {
      setNotificationsCount(0);
      setPendingCount(0);
      return;
    }

    try {
      const [notificationsData, openMatchesData, pending, registration] = await Promise.all([
        authFetch(`${backendUrl}/api/notifications`).catch(() => null),
        authFetch(`${backendUrl}/api/open-matches`).catch(() => null),
        loadPending(backendUrl, profileId),
        profileId
          ? authFetch(`${backendUrl}/api/registration`).catch(() => null)
          : Promise.resolve(null),
      ]);
      setNeedsRegistration(Boolean(registration && !registration.is_registered));
      if (requestId !== requestRef.current) return;
      if (Array.isArray(notificationsData) && Array.isArray(openMatchesData)) {
        const activeOpenMatchIds = new Set(
          openMatchesData
            .filter(
              (match) => match.status === "open" && !match.has_result && !match.result_match_id,
            )
            .map((match) => String(match.id)),
        );
        const ids = new Set(
          notificationsData
            .filter(
              (notification) =>
                notification.notification_type === "open_match_created" &&
                notification.is_read !== true &&
                activeOpenMatchIds.has(String(notification.open_match_id)),
            )
            .map((notification) => String(notification.open_match_id)),
        );
        setNotificationsCount(ids.size);
      } else {
        setNotificationsCount(0);
      }

      setPendingCount(pending.toValidate.length + pending.toUpload.length);
    } catch (error) {
      if (requestId !== requestRef.current) return;
      console.error("Error cargando avisos:", error);
    }
  };

  useEffect(() => {
    if (isLogged) {
      loadCounts();
    } else {
      requestRef.current += 1;
      setNotificationsCount(0);
      setPendingCount(0);
    }
  }, [location.pathname, isLogged, backendUrl, profileId]);
  useEffect(() => {
    const refresh = () => {
      if (isLogged && document.visibilityState !== "hidden") loadCounts();
    };

    window.addEventListener("notificationsUpdated", refresh);
    window.addEventListener("pendingUpdated", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("notificationsUpdated", refresh);
      window.removeEventListener("pendingUpdated", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [isLogged, backendUrl, profileId]);
  useEffect(() => {
    const handleLanguageChanged = () => {
      setLanguage(localStorage.getItem("language") || "es");
    };

    window.addEventListener("languageChanged", handleLanguageChanged);
    return () => {
      window.removeEventListener("languageChanged", handleLanguageChanged);
    };
  }, []);
  if (!isLogged) {
    return null;
  }

  const path = location.pathname;
  const isActive = (...prefixes) => prefixes.some((prefix) => path.startsWith(prefix));
  const initial = (user?.nickname || user?.name || "J").charAt(0).toUpperCase();
  const tabs = [
    {
      to: "/ranking",
      label: t.navbar.ranking,
      icon: <IconRanking />,
      active: isActive("/ranking"),
    },
    {
      to: "/open-matches",
      label: t.navbar.play,
      icon: <IconPlay />,
      active: isActive("/open-matches"),
      dot: notificationsCount > 0,
      hint: notificationsCount > 0 ? `${notificationsCount} ${t.navbar.pendingAlerts}` : "",
    },
    {
      to: "/matches",
      label: t.navbar.matches,
      icon: <IconMatches />,
      active: isActive("/matches", "/upload-result"),
      badge: pendingCount,
      hint: pendingCount > 0 ? `${pendingCount} ${t.navbar.pendingResults}` : "",
    },
    {
      to: "/profile",
      label: t.navbar.me,
      icon: (
        <span className="tabbar-avatar">
          {user?.profile_image ? <img src={user.profile_image} alt="" /> : initial}
        </span>
      ),
      active: isActive("/profile", "/rules"),
      dot: needsRegistration,
      hint: needsRegistration ? t.navbar.registrationPending : "",
    },
    ...(isAdmin
      ? [
          {
            to: "/admin",
            label: t.navbar.admin,
            icon: <IconAdmin />,
            active: isActive("/admin"),
          },
        ]
      : []),
  ];
  return (
    <>
      <nav className="tabbar" aria-label={t.navbar.mainMenu}>
        <Link to="/ranking" className="tabbar-logo">
          Fuera de Pista
        </Link>
        <div className={`tabbar-tabs ${tabs.length > 4 ? "has-five" : ""}`}>
          {tabs.map((tab) => (
            <Link
              key={tab.to}
              to={tab.to}
              className={`tabbar-tab ${tab.active ? "active" : ""}`}
              aria-current={tab.active ? "page" : void 0}
              aria-label={tab.hint ? `${tab.label}, ${tab.hint}` : void 0}
              title={tab.hint || tab.label}
            >
              <span className="tabbar-icon">
                {tab.icon}
                {tab.dot && <span className="tabbar-dot" />}
                {tab.badge > 0 && (
                  <span className="tabbar-badge">{tab.badge > 9 ? "9+" : tab.badge}</span>
                )}
              </span>
              <span className="tabbar-label">{tab.label}</span>
            </Link>
          ))}
        </div>
      </nav>
    </>
  );
};
