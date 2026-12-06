import { useEffect, useState } from "react";
import { translations } from "../i18n/translations";

const DISMISS_KEY = "installBannerDismissed";

const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;

const isIOS = () =>
  /iphone|ipad|ipod/i.test(window.navigator.userAgent) ||
  (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);

const isMobile = () => window.matchMedia?.("(max-width: 899px)").matches;

// Estado común: ¿se puede instalar? (Android/Chrome da un aviso propio; iPhone se hace a mano)
const useInstall = () => {
  const [canPrompt, setCanPrompt] = useState(Boolean(window.__installPrompt));
  const [installed, setInstalled] = useState(isStandalone());

  useEffect(() => {
    const onAvailable = () => setCanPrompt(true);
    const onInstalled = () => {
      setInstalled(true);
      window.__installPrompt = null;
    };
    window.addEventListener("installAvailable", onAvailable);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("installAvailable", onAvailable);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = async () => {
    const promptEvent = window.__installPrompt;
    if (!promptEvent) return false;
    promptEvent.prompt();
    const choice = await promptEvent.userChoice.catch(() => null);
    window.__installPrompt = null;
    setCanPrompt(false);
    if (choice?.outcome === "accepted") setInstalled(true);
    return true;
  };

  return { canPrompt, installed, ios: isIOS(), install };
};

const useT = () => {
  const [language, setLanguage] = useState(localStorage.getItem("language") || "es");
  useEffect(() => {
    const onChange = () => setLanguage(localStorage.getItem("language") || "es");
    window.addEventListener("languageChanged", onChange);
    return () => window.removeEventListener("languageChanged", onChange);
  }, []);
  return (translations[language] || translations.es).installApp;
};

const IosSteps = ({ t }) => (
  <p className="ia-ios">
    {t.iosStep1}{" "}
    <svg className="ia-share" viewBox="0 0 24 24" width="16" height="16" role="img" aria-label={t.shareIcon}>
      <path
        d="M12 3v12M8 7l4-4 4 4M6 11H5v10h14V11h-1"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>{" "}
    {t.iosStep2}
  </p>
);

// Fila para Yo → Cuenta.
export const InstallAppRow = () => {
  const t = useT();
  const { canPrompt, installed, ios, install } = useInstall();
  const [showIos, setShowIos] = useState(false);

  if (installed || (!canPrompt && !ios)) return null;

  return (
    <div className="pf-account-row ia-row">
      <span className="pf-account-label">
        <span>{t.title}</span>
        <small>{t.help}</small>
        {showIos && <IosSteps t={t} />}
      </span>
      <button
        type="button"
        className="ia-btn"
        onClick={() => (canPrompt ? install() : setShowIos((value) => !value))}
        aria-expanded={ios && !canPrompt ? showIos : undefined}
      >
        {t.install}
      </button>
    </div>
  );
};

// Aviso flotante en el móvil, una sola vez (se puede cerrar).
export const InstallAppBanner = () => {
  const t = useT();
  const { canPrompt, installed, ios, install } = useInstall();
  const [dismissed, setDismissed] = useState(localStorage.getItem(DISMISS_KEY) === "1");
  const [showIos, setShowIos] = useState(false);
  const isLogged = Boolean(localStorage.getItem("token"));

  if (!isLogged || installed || dismissed || !isMobile() || (!canPrompt && !ios)) return null;

  const close = () => {
    localStorage.setItem(DISMISS_KEY, "1");
    setDismissed(true);
  };

  return (
    <div className="ia-banner" role="region" aria-label={t.title}>
      <img src="/icons/icon-192.png" alt="" className="ia-icon" />
      <div className="ia-text">
        <strong>{t.bannerTitle}</strong>
        {showIos ? <IosSteps t={t} /> : <span>{t.bannerText}</span>}
      </div>
      {!showIos && (
        <button
          type="button"
          className="ia-btn"
          onClick={async () => {
            if (canPrompt) {
              await install();
              close();
            } else {
              setShowIos(true);
            }
          }}
        >
          {t.install}
        </button>
      )}
      <button type="button" className="ia-close" onClick={close} aria-label={t.close}>
        ✕
      </button>
    </div>
  );
};
