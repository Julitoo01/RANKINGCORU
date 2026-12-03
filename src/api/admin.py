import os
import inspect
from flask_admin import Admin
from . import models
from .models import db
from flask_admin.contrib.sqla import ModelView


def setup_admin(app):
    app.secret_key = os.environ.get("FLASK_APP_KEY", "sample key")

    # El panel de base de datos no tiene login: solo se activa a propósito
    # (ENABLE_DB_ADMIN=1), normalmente en local. Vive en /db-admin para no
    # chocar con el panel de administración de la web (/admin).
    if os.environ.get("ENABLE_DB_ADMIN") != "1":
        return

    admin = Admin(
        app,
        name="Fuera de Pista · Base de datos",
        url="/db-admin",
        endpoint="db_admin",
    )

    # Dynamically add all models to the admin interface
    for name, obj in inspect.getmembers(models):
        # Verify that the object is a SQLAlchemy model before adding it to the admin.
        if inspect.isclass(obj) and issubclass(obj, db.Model):
            admin.add_view(ModelView(obj, db.session))