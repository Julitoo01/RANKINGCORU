
import click
from api.models import db, User

"""
In this file, you can add as many commands as you want using the @app.cli.command decorator
Flask commands are usefull to run cronjobs or tasks outside of the API but sill in integration 
with youy database, for example: Import the price of bitcoin every night as 12am
"""
def setup_commands(app):
    
    """ 
    This is an example command "insert-test-users" that you can run from the command line
    by typing: $ flask insert-test-users 5
    Note: 5 is the number of users to add
    """
    @app.cli.command("insert-test-users") # name of our command
    @click.argument("count") # argument of out command
    def insert_test_users(count):
        print("Creating test users")
        for x in range(1, int(count) + 1):
            user = User()
            user.email = "test_user" + str(x) + "@test.com"
            user.password = "123456"
            user.is_active = True
            db.session.add(user)
            db.session.commit()
            print("User: ", user.email, " created.")

        print("All test users created")

    @app.cli.command("insert-test-data")
    def insert_test_data():
        pass

    @app.cli.command("make-admin")
    @click.argument("email")
    def make_admin(email):
        """Convierte en administrador al usuario con ese email: $ flask make-admin tu@email.com"""
        from api.models import User, db

        user = User.query.filter(User.email == email.strip().lower()).first()
        if not user:
            print(f"No hay ningún usuario con el email {email}. Regístrate primero en la web.")
            return
        user.is_admin = True
        db.session.commit()
        print(f"{user.email} ya es administrador.")

    @app.cli.command("weekly-report")
    def weekly_report_command():
        """Prepara la Crónica de la semana de cada nivel (para un cron los lunes)."""
        from api.routes import build_weekly_report, report_levels

        for level in report_levels():
            report, is_new = build_weekly_report(level)
            print(f"{level}: {'creada' if is_new else 'ya existía'}")

    @app.cli.command("generate-vapid-keys")
    def generate_vapid_keys():
        """Genera las claves para las notificaciones en el móvil (Web Push)."""
        import base64

        from cryptography.hazmat.primitives import serialization
        from cryptography.hazmat.primitives.asymmetric import ec

        def b64url(data):
            return base64.urlsafe_b64encode(data).rstrip(b"=").decode()

        key = ec.generate_private_key(ec.SECP256R1())
        private = key.private_numbers().private_value.to_bytes(32, "big")
        public = key.public_key().public_bytes(
            serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
        )
        print("Pon estas variables en el entorno (.env y Render):\n")
        print(f"VAPID_PUBLIC_KEY={b64url(public)}")
        print(f"VAPID_PRIVATE_KEY={b64url(private)}")
        print("VAPID_SUBJECT=mailto:tu-email@ejemplo.com")

    @app.cli.command("send-result-reminders")
    def send_result_reminders_command():
        """Avisa a los jugadores de partidos ya terminados para que suban el resultado.
        Pensado para un cron cada 15 minutos: $ flask send-result-reminders"""
        from api.routes import expire_old_open_matches, send_result_reminders

        expire_old_open_matches()
        sent = send_result_reminders()
        print(f"Recordatorios enviados: {sent}")