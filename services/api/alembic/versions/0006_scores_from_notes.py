"""stop storing the score

It's worked out from the notes on the way out now (vision/scoring.py), so every scan follows today's rules.

Revision ID: 0006
Revises: 0005

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006"
down_revision: Union[str, Sequence[str], None] = "0005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_column("scans", "scores")


def downgrade() -> None:
    """The column comes back empty. The older code shows no score then, and looking at a photo again fills it."""
    op.add_column("scans", sa.Column("scores", postgresql.JSONB(astext_type=sa.Text()), nullable=True))
