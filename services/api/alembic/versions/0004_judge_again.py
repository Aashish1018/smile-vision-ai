"""judge the scans that are already there by the new rule for "see a dentist first"

Only extreme cases come first now (vision/triage.py). A scan that was held back for less becomes an ordinary one. Its
score and its preview were never made, so whoever wants them has the photo looked at again.

Revision ID: 0004
Revises: 0003

"""

from typing import Sequence, Union

from alembic import op

revision: str = "0004"
down_revision: Union[str, Sequence[str], None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        UPDATE scans SET triage = '{"level": "routine", "reasons": []}'
        WHERE triage->>'level' = 'see_dentist' AND NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(findings->'observations') AS o
            WHERE o->>'category' IN ('soft_tissue_lesion', 'visible_decay', 'gum_inflammation')
              AND o->>'severity' = 'marked' AND (o->>'confidence')::float >= 0.7
        )
        """
    )
    # Guesses aren't notes any more.
    op.execute(
        """
        UPDATE scans SET findings = jsonb_set(findings, '{observations}', (
            SELECT coalesce(jsonb_agg(o), '[]') FROM jsonb_array_elements(findings->'observations') AS o
            WHERE (o->>'confidence')::float >= 0.5
        ))
        """
    )


def downgrade() -> None:
    """The old rule isn't there any more, so there's nothing to go back to."""
