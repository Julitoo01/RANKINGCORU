import { useEffect, useRef, useState } from "react";

// Deslizar hacia abajo (estando arriba del todo) para recargar la pantalla.
// Solo en móvil, solo en pantallas de consulta y nunca con un formulario o
// una ventana abiertos, para no perder nada de lo escrito.
const PULL_TRIGGER = 72;
const PULL_MAX = 110;

const canPullHere = (pathname) => {
  const allowed =
    ["/ranking", "/open-matches", "/matches", "/profile", "/notifications"].includes(pathname) ||
    pathname.startsWith("/player/");
  if (!allowed) return false;
  const openDialog = [...document.querySelectorAll('[aria-modal="true"]')].some(
    (element) => element.getClientRects().length > 0,
  );
  if (openDialog) return false;
  if (document.querySelector("main form")) return false;
  return true;
};

export const usePullToRefresh = (pathname, onRefresh) => {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const start = useRef(null);
  const pullRef = useRef(0);

  useEffect(() => {
    const isTouch =
      window.matchMedia?.("(pointer: coarse)").matches ||
      "ontouchstart" in window ||
      navigator.maxTouchPoints > 0;
    if (!isTouch) return undefined;

    const onStart = (event) => {
      if (window.scrollY > 0 || !canPullHere(pathname) || event.touches.length !== 1) {
        start.current = null;
        return;
      }
      start.current = event.touches[0].clientY;
    };

    const onMove = (event) => {
      if (start.current === null) return;
      const distance = event.touches[0].clientY - start.current;
      if (distance <= 0 || window.scrollY > 0) {
        pullRef.current = 0;
        setPull(0);
        return;
      }
      // Resistencia: cuanto más se estira, menos avanza.
      const eased = Math.min(PULL_MAX, distance * 0.5);
      pullRef.current = eased;
      setPull(eased);
      if (event.cancelable) event.preventDefault();
    };

    const onEnd = () => {
      if (start.current === null) return;
      start.current = null;
      if (pullRef.current >= PULL_TRIGGER * 0.75) {
        setRefreshing(true);
        setPull(PULL_TRIGGER * 0.6);
        Promise.resolve(onRefresh()).finally(() => {
          setTimeout(() => {
            setRefreshing(false);
            setPull(0);
          }, 450);
        });
      } else {
        setPull(0);
      }
      pullRef.current = 0;
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [pathname, onRefresh]);

  return { pull, refreshing };
};

export const PullIndicator = ({ pull, refreshing, label }) => {
  if (!pull && !refreshing) return null;
  const ready = pull >= PULL_TRIGGER * 0.75;
  return (
    <div
      className={`ptr ${refreshing ? "is-refreshing" : ""}`}
      style={{ transform: `translate(-50%, ${Math.round(pull - 46)}px)` }}
      role="status"
      aria-live="polite"
    >
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        aria-hidden="true"
        style={{ transform: refreshing ? undefined : `rotate(${ready ? 180 : pull * 2}deg)` }}
      >
        <path
          d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {refreshing && <span className="sr-only">{label}</span>}
    </div>
  );
};
