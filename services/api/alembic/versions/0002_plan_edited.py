"""remember when a dentist changed the draft

Revision ID: 0002
Revises: 0001

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: Union[str, Sequence[str], None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("care_plans", sa.Column("edited", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.alter_column("care_plans", "edited", server_default=None)


def downgrade() -> None:
    op.drop_column("care_plans", "edited")
