import { Link } from "react-router-dom";

// Pie discreto: una línea con la marca y los enlaces legales, sin tarjeta.
export const Footer = () => {
  return (
    <footer className="app-footer">
      <div className="app-footer-content">
        <p className="app-footer-brand">
          <strong>Fuera de Pista</strong>
          <span aria-hidden="true">·</span>
          <span>Pádel en A Coruña</span>
        </p>

        <nav className="app-footer-links" aria-label="Información legal">
          <Link to="/terms">Términos</Link>
          <Link to="/privacy">Privacidad</Link>
          <a href="mailto:contacto@fueradepista.app">Contacto</a>
        </nav>
      </div>
    </footer>
  );
};
