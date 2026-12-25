"""judge the scans that swollen gums had held back

They're said first now, and hide nothing (vision/triage.py).

Revision ID: 0005
Revises: 0004

"""

from typing import Sequence, Union

from alembic import op

revision: str = "0005"
down_revision: Union[str, Sequence[str], None] = "0004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        UPDATE scans SET triage = jsonb_build_object('level', 'routine', 'reasons', jsonb_build_array(
            'Badly swollen or bleeding gums should be looked at before anything cosmetic.'))
        WHERE triage->>'level' = 'see_dentist' AND NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(findings->'observations') AS o
            WHERE o->>'category' IN ('soft_tissue_lesion', 'visible_decay')
              AND o->>'severity' = 'marked' AND (o->>'confidence')::float >= 0.7
        )
        """
    )


def downgrade() -> None:
    """The old rule isn't there any more, so there's nothing to go back to."""
