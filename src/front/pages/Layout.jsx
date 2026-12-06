import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Navbar } from "../components/Navbar";
import { Footer } from "../components/Footer";
import { LanguageButton } from "../components/LanguageButton";
import { InstallAppBanner } from "../components/InstallApp";

export const Layout = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  const isLogged = Boolean(localStorage.getItem("token"));
  return (
    <>
      {!isLogged && <LanguageButton />}
      <Navbar />
      <main className="main-container">
        <Outlet />
      </main>
      <Footer />
      <InstallAppBanner />
    </>
  );
};
