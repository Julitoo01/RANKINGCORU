"""Lista de espera en partidos completos y notificaciones en el móvil

Revision ID: e6b2c4d8f1a3
Revises: d3f5a8c1e9b7
Create Date: 2026-12-06 13:30:00

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'e6b2c4d8f1a3'
down_revision = 'd3f5a8c1e9b7'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'open_match_waitlist',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('open_match_id', sa.Integer(), nullable=False),
        sa.Column('player_profile_id', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['open_match_id'], ['open_matches.id']),
        sa.ForeignKeyConstraint(['player_profile_id'], ['player_profiles.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('open_match_id', 'player_profile_id', name='uq_waitlist_player'),
    )

    op.create_table(
        'push_subscriptions',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('endpoint', sa.Text(), nullable=False),
        sa.Column('p256dh', sa.String(length=255), nullable=False),
        sa.Column('auth', sa.String(length=255), nullable=False),
        sa.Column('user_agent', sa.String(length=255), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('endpoint'),
    )


def downgrade():
    op.drop_table('push_subscriptions')
    op.drop_table('open_match_waitlist')
