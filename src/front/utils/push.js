// Notificaciones en el móvil (Web Push) desde el navegador.
import { authFetch } from "./authFetch";

const backendUrl = () => import.meta.env.VITE_BACKEND_URL;

const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;

const isIOS = () =>
  /iphone|ipad|ipod/i.test(window.navigator.userAgent) ||
  (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);

const toUint8Array = (base64) => {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = window.atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
};

const getRegistration = async () => {
  if (!("serviceWorker" in navigator)) return null;
  return navigator.serviceWorker.getRegistration();
};

let publicKeyPromise = null;
const getPublicKey = () => {
  if (!publicKeyPromise) {
    publicKeyPromise = fetch(`${backendUrl()}/api/push/public-key`)
      .then((response) => response.json())
      .then((data) => data?.public_key || null)
      .catch(() => null);
  }
  return publicKeyPromise;
};

/*
  Estado en este dispositivo:
  - "off-server": el servidor no tiene las notificaciones configuradas (no se muestra nada)
  - "unsupported": este navegador no las admite
  - "install-first": iPhone sin instalar la app (Apple solo las permite instaladas)
  - "denied": el jugador las bloqueó en el navegador
  - "on" / "off"
*/
export const getPushState = async () => {
  if (window.__demoPush) return window.__demoPush.getState();

  const publicKey = await getPublicKey();
  if (!publicKey) return "off-server";

  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!supported) return isIOS() && !isStandalone() ? "install-first" : "unsupported";
  if (Notification.permission === "denied") return "denied";

  const registration = await getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  return subscription ? "on" : "off";
};

export const enablePush = async () => {
  if (window.__demoPush) return window.__demoPush.enable();

  const publicKey = await getPublicKey();
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";

  const registration = (await getRegistration()) || (await navigator.serviceWorker.ready);
  const subscription =
    (await registration.pushManager.getSubscription()) ||
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: toUint8Array(publicKey),
    }));

  await authFetch(`${backendUrl()}/api/push/subscribe`, {
    method: "POST",
    body: JSON.stringify(subscription.toJSON()),
  });
  return "on";
};

export const disablePush = async () => {
  if (window.__demoPush) return window.__demoPush.disable();

  const registration = await getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (subscription) {
    await authFetch(`${backendUrl()}/api/push/unsubscribe`, {
      method: "POST",
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    }).catch(() => null);
    await subscription.unsubscribe().catch(() => null);
  }
  return "off";
};
