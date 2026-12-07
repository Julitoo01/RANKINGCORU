"""Recordatorio para subir el resultado de los partidos abiertos

Revision ID: d3f5a8c1e9b7
Revises: b7c4e1a9d2f3
Create Date: 2026-12-06 12:50:00

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'd3f5a8c1e9b7'
down_revision = 'b7c4e1a9d2f3'
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table('open_matches', schema=None) as batch_op:
        batch_op.add_column(sa.Column('result_reminder_sent_at', sa.DateTime(), nullable=True))

    # Los partidos ya terminados antes de este cambio no reciben recordatorio.
    op.execute(
        "UPDATE open_matches SET result_reminder_sent_at = CURRENT_TIMESTAMP "
        "WHERE result_match_id IS NOT NULL OR status <> 'closed'"
    )


def downgrade():
    with op.batch_alter_table('open_matches', schema=None) as batch_op:
        batch_op.drop_column('result_reminder_sent_at')
