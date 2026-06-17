"""Initial bulk_challenge_manager tables

Creates the four plugin-owned tables: challenge_layout, challenge_penalties,
challenge_bonuses and challenge_availability.

This migration only runs on MySQL/MariaDB/Postgres. On SQLite, CTFd's plugin
migration runner falls back to db.create_all() (see CTFd/plugins/migrations.py),
so the models are the source of truth there. Keep this file in sync with the
SQLAlchemy models defined in __init__.py.

Revision ID: bcm_0001
Revises:
Create Date: 2025-06-17 00:00:00.000000
"""
import sqlalchemy as sa

# revision identifiers, used by Alembic
revision = "bcm_0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade(op=None):
    # Each table is wrapped in its own try/except so that re-running the
    # migration over a database that already has the tables (e.g. an install
    # that previously relied on db.create_all()) is a no-op rather than a hard
    # failure. CTFd records the applied revision afterwards.
    try:
        op.create_table(
            "challenge_layout",
            sa.Column("id", sa.Integer, primary_key=True),
            sa.Column("name", sa.Text),
            sa.Column("value", sa.JSON),
        )
    except Exception as e:
        print(f"challenge_layout creation skipped: {e}")

    try:
        op.create_table(
            "challenge_penalties",
            sa.Column("id", sa.Integer, primary_key=True),
            sa.Column(
                "challenge_id",
                sa.Integer,
                sa.ForeignKey("challenges.id", ondelete="CASCADE"),
                unique=True,
            ),
            sa.Column("penalty_type", sa.String(20), server_default="percentage"),
            sa.Column("penalty_value", sa.Integer, server_default="0"),
            sa.Column("enabled", sa.Boolean, server_default=sa.true()),
        )
    except Exception as e:
        print(f"challenge_penalties creation skipped: {e}")

    try:
        op.create_table(
            "challenge_bonuses",
            sa.Column("id", sa.Integer, primary_key=True),
            sa.Column(
                "challenge_id",
                sa.Integer,
                sa.ForeignKey("challenges.id", ondelete="CASCADE"),
                unique=True,
            ),
            sa.Column("bonus_type", sa.String(20), server_default="percentage"),
            sa.Column("bonus_value", sa.Integer, server_default="0"),
            sa.Column("bonus_solves", sa.Integer, server_default="3"),
            sa.Column("bonus_decrement", sa.Integer, server_default="0"),
            sa.Column("enabled", sa.Boolean, server_default=sa.true()),
        )
    except Exception as e:
        print(f"challenge_bonuses creation skipped: {e}")

    try:
        op.create_table(
            "challenge_availability",
            sa.Column("id", sa.Integer, primary_key=True),
            sa.Column(
                "challenge_id",
                sa.Integer,
                sa.ForeignKey("challenges.id", ondelete="CASCADE"),
                unique=True,
            ),
            sa.Column("available_at", sa.DateTime),
        )
    except Exception as e:
        print(f"challenge_availability creation skipped: {e}")


def downgrade(op=None):
    for table in (
        "challenge_availability",
        "challenge_bonuses",
        "challenge_penalties",
        "challenge_layout",
    ):
        try:
            op.drop_table(table)
        except Exception as e:
            print(f"{table} drop skipped: {e}")
