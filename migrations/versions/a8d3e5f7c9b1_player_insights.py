"""Entrenador y resumen de temporada con IA

Revision ID: a8d3e5f7c9b1
Revises: f2a7c9e1b4d6
Create Date: 2026-12-13 17:30:00

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'a8d3e5f7c9b1'
down_revision = 'f2a7c9e1b4d6'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'player_insights',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('profile_id', sa.Integer(), nullable=False),
        sa.Column('season_id', sa.Integer(), nullable=False),
        sa.Column('kind', sa.String(length=20), nullable=False),
        sa.Column('matches_count', sa.Integer(), nullable=False),
        sa.Column('stats_json', sa.Text(), nullable=False),
        sa.Column('content_json', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['profile_id'], ['player_profiles.id']),
        sa.ForeignKeyConstraint(['season_id'], ['seasons.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('profile_id', 'season_id', 'kind', name='uq_player_insight'),
    )


def downgrade():
    op.drop_table('player_insights')
