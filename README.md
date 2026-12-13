<h1 align="center">🎾 Fuera de Pista · Ranking de pádel</h1>

<p align="center">
  Aplicación web full-stack para organizar una liga social de pádel en A Coruña:<br/>
  ranking por niveles, partidos abiertos, resultados validados por los rivales e inscripción por temporadas.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-18-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React"/>
  <img src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite"/>
  <img src="https://img.shields.io/badge/React_Router-6-CA4245?style=flat-square&logo=reactrouter&logoColor=white" alt="React Router"/>
  <img src="https://img.shields.io/badge/Python-3.10+-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python"/>
  <img src="https://img.shields.io/badge/Flask-000000?style=flat-square&logo=flask&logoColor=white" alt="Flask"/>
  <img src="https://img.shields.io/badge/SQLAlchemy-D71F00?style=flat-square&logo=sqlalchemy&logoColor=white" alt="SQLAlchemy"/>
  <img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL"/>
  <img src="https://img.shields.io/badge/JWT-000000?style=flat-square&logo=jsonwebtokens&logoColor=white" alt="JWT"/>
  <img src="https://img.shields.io/badge/Stripe-635BFF?style=flat-square&logo=stripe&logoColor=white" alt="Stripe"/>
</p>

---

## ✨ Funcionalidades

### Para los jugadores
- **Registro rápido**: solo nombre, email, teléfono y contraseña. El resto (nivel, posición, foto, Instagram) se completa después desde el perfil.
- **Ranking por niveles** (Iniciación, Bronce, Plata, Oro y Diamante) ordenado por porcentaje de victorias.
  - El porcentaje solo cuenta a partir de **7 partidos jugados**. Con menos, el jugador aparece como *incompleto*, al final del ranking.
- **Partidos abiertos**: un jugador crea un partido (club, día y hora) y los demás de su nivel se apuntan hasta completar los 4. Mientras no está completo solo se ve cuántas plazas quedan, no quién se ha apuntado, para que nadie se eche atrás según quién juegue (el admin sí lo ve).
- **Subida de resultados**: se escribe el marcador (`6-3/6-4`, `4-6 6-3 7-6`…) y la app **deduce el ganador** sola: gana quien se lleva 2 sets.
- **Validación por los rivales**: el resultado no cuenta en el ranking hasta que un jugador del equipo contrario lo confirma.
- **Perfil público** de cada jugador, con su posición en el nivel y los partidos de la temporada. Email y teléfono nunca se muestran a otros jugadores.
- **Avisos** dentro de la web, con historial y opción de marcar todos como leídos. También se mandan por **email** si el jugador no los desactiva.
- **Notificaciones en el móvil** (Web Push): cada jugador las activa en Yo → Cuenta. Funcionan en Android y en iPhone con la web instalada como app (iOS 16.4+).
- **Lista de espera**: en los partidos completos te puedes apuntar en reserva. Si alguien se sale entra el primero de la lista automáticamente (y se le avisa). Con alguien en lista de espera puedes salirte aunque falten menos de 24 horas; si no hay nadie, el partido vuelve a quedar abierto.
- **Tu entrenador** (en el perfil, desde 3 partidos): análisis con humor de tu temporada: en qué lado ganas más, tu pareja ideal, tu bestia negra y un consejo del míster.
- **Tu temporada en una tarjeta** (`/temporada`): título de la temporada (La Apisonadora, Rey del revés, Especialista en infartos…), tus números y tu mejor partido, con imagen para compartir. Al cerrar la temporada se avisa a cada jugador. Ambos los escribe Claude si hay `ANTHROPIC_API_KEY` y se guardan hasta que juegas otro partido.
- **La Crónica de la semana**: cada lunes, un resumen con humor de cada nivel: el que más puestos sube («El cohete»), el MVP, el «Premio Botellín» al que peor semana ha tenido y los resultados más destacados. La escribe Claude si hay `ANTHROPIC_API_KEY`. Se genera la primera vez que alguien la abre, o con un cron los lunes (`POST /api/tasks/weekly-report` o `flask weekly-report`), que además avisa a los jugadores.
- **Recordatorio para subir el resultado**: al terminar la hora de un partido completo sin resultado, se avisa (en la web y por email) solo a sus 4 jugadores, una vez. Se comprueba al usar la web y, para que llegue a su hora aunque nadie entre, con un cron cada 15 minutos: `flask send-result-reminders` o `POST /api/tasks/result-reminders` con la cabecera `X-Cron-Secret` (gratis con cron-job.org).
- Interfaz en **español e inglés**.

### Temporadas e inscripción
- Temporadas **cuatrimestrales** fijas: enero–abril, mayo–agosto y septiembre–diciembre.
- Inscripción de **40 € por temporada**:
  - con **tarjeta**, mediante Stripe Checkout,
  - o de forma **manual** (Bizum, transferencia o en mano), que confirma el administrador.
- Solo los jugadores inscritos aparecen en el ranking y pueden jugar.
- Al cerrar una temporada se guarda una **foto del ranking final** y empieza la siguiente.

### Panel de administración
- Aprobar jugadores y asignarles nivel.
- Gestionar inscripciones y pagos, con el total recaudado.
- Revisar y anular partidos, y gestionar partidos abiertos.
- Editar las reglas de la liga y cerrar temporadas.

---

## 🧱 Arquitectura

```
┌────────────────────────┐        JSON + JWT        ┌──────────────────────────┐
│  Frontend · React 18   │ ───────────────────────► │  API REST · Flask        │
│  Vite + React Router   │ ◄─────────────────────── │  SQLAlchemy + Alembic    │
└────────────────────────┘                          └────────────┬─────────────┘
                                                                 │
                                   ┌─────────────────────────────┼──────────────────────┐
                                   ▼                             ▼                      ▼
                             PostgreSQL                 Stripe Checkout          SMTP (emails)
```

- **Autenticación** con JWT. Rutas protegidas para jugadores y para administradores.
- **Lógica de negocio en el backend**: el ranking se recalcula en el servidor a partir de los partidos confirmados.
- **Misma regla de marcador en los dos lados**: `src/api/score.py` y `src/front/utils/score.js`. Así el formulario avisa antes de enviar y la API valida igualmente.
- **Fechas en hora de España** (`Europe/Madrid`): los partidos se juegan en A Coruña.

---

## 📁 Estructura

```
src/
├── app.py                 # Arranque de Flask y servido del frontend
├── api/
│   ├── models.py          # Usuarios, perfiles, temporadas, inscripciones, partidos, avisos
│   ├── routes.py          # Endpoints de la API
│   ├── score.py           # Lectura del marcador y ganador
│   ├── payments.py        # Stripe Checkout
│   └── mailer.py          # Emails de aviso por SMTP
└── front/
    ├── routes.jsx         # Rutas de la app
    ├── pages/             # Ranking, Partidos, Subir resultado, Perfil, Avisos, Admin…
    ├── components/        # Navbar, tarjetas de partido, inscripción, resumen de temporada…
    ├── utils/             # authFetch, horarios, marcador, avisos pendientes
    └── i18n/              # Traducciones ES / EN
migrations/                # Migraciones de base de datos (Alembic)
```

---

## 🚀 Puesta en marcha

**Requisitos:** Python 3.10+, Pipenv, Node 20+ y PostgreSQL (o SQLite para pruebas).

```bash
# 1. Backend
pipenv install
cp .env.example .env          # y rellena DATABASE_URL y FLASK_APP_KEY
pipenv run upgrade            # crea las tablas
pipenv run start              # API en http://localhost:3001

# 2. Frontend (en otra terminal)
npm install
npm run start                 # web en http://localhost:3000
```

### Variables de entorno

| Variable | Obligatoria | Para qué sirve |
|---|---|---|
| `DATABASE_URL` | ✅ | Conexión a la base de datos |
| `FLASK_APP_KEY` | ✅ | Clave secreta para firmar los tokens de sesión (JWT) |
| `VITE_BACKEND_URL` | ✅ | URL de la API para el frontend |
| `FRONTEND_URL` | Para pagos y emails | URL de la web, para volver tras pagar y para los enlaces de los emails |
| `STRIPE_SECRET_KEY` | Opcional | Activa el pago con tarjeta. Sin ella, solo hay pago manual |
| `MANUAL_PAYMENT_INSTRUCTIONS` | Opcional | Texto con los datos de Bizum o transferencia |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | Opcional | Activan los avisos por email |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Opcional | Activan las notificaciones en el móvil. Se generan con `flask generate-vapid-keys` |
| `ADMIN_EMAILS` | Recomendada | Emails de los administradores, separados por comas. También: `flask make-admin email` |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Opcional | La Crónica de la semana escrita con IA (sin clave, frases preparadas) |
| `CRON_SECRET` | Opcional | Clave para `POST /api/tasks/result-reminders` (cron que avisa de subir el resultado a su hora) |

---

## 🔌 API (resumen)

| Método | Ruta | Descripción |
|---|---|---|
| `POST` | `/api/register` · `/api/login` | Registro e inicio de sesión |
| `GET` `PUT` | `/api/profile` | Ver y editar el perfil propio |
| `GET` | `/api/ranking?level=` | Ranking de la temporada |
| `GET` | `/api/players/<id>` | Perfil público de un jugador |
| `POST` | `/api/matches` | Subir un resultado |
| `POST` | `/api/matches/<id>/confirm` | Confirmar el resultado (equipo rival) |
| `GET` `POST` | `/api/open-matches` | Partidos abiertos |
| `GET` | `/api/registration` | Estado de la inscripción |
| `POST` | `/api/registration/checkout` · `/manual` | Pagar con tarjeta o apuntarse con pago manual |
| `GET` `PUT` | `/api/notifications` · `/read-all` | Avisos |
| `GET` `PUT` | `/api/admin/registrations` | Gestión de pagos (admin) |

---

## 👤 Autor

**Julio Lapuente** · Desarrollador Full-Stack

[![GitHub](https://img.shields.io/badge/GitHub-Julitoo01-181717?style=flat-square&logo=github)](https://github.com/Julitoo01)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-Julio_Lapuente-0A66C2?style=flat-square&logo=linkedin)](https://www.linkedin.com/in/julio-eugenio-lapuente-junquera-1172b0325/)
