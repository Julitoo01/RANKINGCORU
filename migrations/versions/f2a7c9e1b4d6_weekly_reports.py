"""La Crónica de la semana

Revision ID: f2a7c9e1b4d6
Revises: e6b2c4d8f1a3
Create Date: 2026-12-10 10:30:00

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'f2a7c9e1b4d6'
down_revision = 'e6b2c4d8f1a3'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'weekly_reports',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('season_id', sa.Integer(), nullable=True),
        sa.Column('level', sa.String(length=50), nullable=False),
        sa.Column('week_start', sa.Date(), nullable=False),
        sa.Column('stats_json', sa.Text(), nullable=False),
        sa.Column('content_json', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['season_id'], ['seasons.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('level', 'week_start', name='uq_weekly_report'),
    )


def downgrade():
    op.drop_table('weekly_reports')
