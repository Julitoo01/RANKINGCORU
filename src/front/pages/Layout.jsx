import { useCallback, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Navbar } from "../components/Navbar";
import { Footer } from "../components/Footer";
import { LanguageButton } from "../components/LanguageButton";
import { InstallAppBanner } from "../components/InstallApp";
import { PullIndicator, usePullToRefresh } from "../components/PullToRefresh";

export const Layout = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  const isLogged = Boolean(localStorage.getItem("token"));

  // Deslizar para recargar: se vuelve a montar la pantalla, que pide sus datos otra vez.
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => {
    setRefreshKey((key) => key + 1);
    window.dispatchEvent(new Event("notificationsUpdated"));
  }, []);
  const { pull, refreshing } = usePullToRefresh(pathname, refresh);
  return (
    <>
      {!isLogged && <LanguageButton />}
      <Navbar />
      <PullIndicator pull={pull} refreshing={refreshing} label="Actualizando" />
      <main className="main-container">
        <Outlet key={refreshKey} />
      </main>
      <Footer />
      <InstallAppBanner />
    </>
  );
};
