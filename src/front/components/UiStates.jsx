// Piezas comunes de interfaz: siluetas de carga y pantallas vacías.

// Silueta gris mientras cargan los datos (en vez de "Cargando...").
// variant "list": filas tipo ranking · "cards": tarjetas de partido.
export const Skeleton = ({ variant = "cards", count = 3, label = "Cargando" }) => (
  <div className={`sk sk-${variant}`} role="status" aria-live="polite" aria-busy="true">
    <span className="sr-only">{label}</span>
    {Array.from({ length: count }).map((_, index) =>
      variant === "list" ? (
        <div className="sk-row" key={index} aria-hidden="true">
          <span className="sk-block sk-dot" />
          <span className="sk-block sk-avatar" />
          <span className="sk-block sk-line" style={{ width: `${45 + ((index * 17) % 30)}%` }} />
          <span className="sk-block sk-num" />
        </div>
      ) : (
        <div className="sk-card" key={index} aria-hidden="true">
          <span className="sk-block sk-time" />
          <div className="sk-card-body">
            <span className="sk-block sk-line" style={{ width: "62%" }} />
            <span className="sk-block sk-line sk-thin" style={{ width: "40%" }} />
            <span className="sk-block sk-line sk-thin" style={{ width: "78%" }} />
          </div>
        </div>
      ),
    )}
  </div>
);

const ICONS = {
  calendar: (
    <path
      d="M5 6h14v14H5zM5 10h14M9 3v4M15 3v4"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  ball: (
    <>
      <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="2" />
      <path
        d="M6 8c3 1 5 4 4.5 8M18 16c-3-1-5-4-4.5-8"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </>
  ),
  trophy: (
    <path
      d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  mail: (
    <path
      d="M4 6h16v12H4zM4 7l8 6 8-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    />
  ),
};

// Pantalla vacía con icono, explicación y (opcional) una acción.
export const EmptyState = ({ icon = "ball", title, text, children }) => (
  <div className="rk-state rk-empty es-card">
    <span className="es-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="26" height="26">
        {ICONS[icon]}
      </svg>
    </span>
    <strong>{title}</strong>
    {text && <p>{text}</p>}
    {children && <div className="es-actions">{children}</div>}
  </div>
);
