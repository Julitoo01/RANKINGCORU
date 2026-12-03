"""Inscripciones por temporada, precio de temporada y avisos por email

Revision ID: b7c4e1a9d2f3
Revises: fdc24e511d7d
Create Date: 2026-12-03 13:30:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'b7c4e1a9d2f3'
down_revision = 'fdc24e511d7d'
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table('users', schema=None) as batch_op:
        batch_op.add_column(
            sa.Column('email_notifications', sa.Boolean(), nullable=False, server_default=sa.true())
        )

    with op.batch_alter_table('seasons', schema=None) as batch_op:
        batch_op.add_column(
            sa.Column('price_cents', sa.Integer(), nullable=False, server_default='4000')
        )

    op.create_table(
        'season_registrations',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('season_id', sa.Integer(), nullable=False),
        sa.Column('profile_id', sa.Integer(), nullable=False),
        sa.Column('status', sa.String(length=20), nullable=False),
        sa.Column('method', sa.String(length=20), nullable=True),
        sa.Column('amount_cents', sa.Integer(), nullable=True),
        sa.Column('stripe_session_id', sa.String(length=255), nullable=True),
        sa.Column('paid_at', sa.DateTime(), nullable=True),
        sa.Column('marked_paid_by_id', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(['marked_paid_by_id'], ['users.id']),
        sa.ForeignKeyConstraint(['profile_id'], ['player_profiles.id']),
        sa.ForeignKeyConstraint(['season_id'], ['seasons.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('season_id', 'profile_id', name='uq_registration_season_profile'),
    )


def downgrade():
    op.drop_table('season_registrations')

    with op.batch_alter_table('seasons', schema=None) as batch_op:
        batch_op.drop_column('price_cents')

    with op.batch_alter_table('users', schema=None) as batch_op:
        batch_op.drop_column('email_notifications')
