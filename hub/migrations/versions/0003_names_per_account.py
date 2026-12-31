"""names per account

The id of a name is calculated from the name, so two accounts may have the same one. The account becomes part of the key.
No row changes. The constraints keep their names.

Revision ID: 0003
Revises: 0002
"""
from alembic import op

revision = '0003'
down_revision = '0002'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint('mentions_entity_id_fkey', 'mentions', type_='foreignkey')
    op.drop_constraint('entities_pkey', 'entities', type_='primary')
    op.create_primary_key('entities_pkey', 'entities', ['id', 'user_id'])
    op.create_foreign_key('mentions_entity_id_fkey', 'mentions', 'entities', ['entity_id', 'user_id'], ['id', 'user_id'], ondelete='CASCADE')


def downgrade() -> None:
    # Fails and changes nothing once two accounts have the same name: the old key cannot hold both.
    op.drop_constraint('mentions_entity_id_fkey', 'mentions', type_='foreignkey')
    op.drop_constraint('entities_pkey', 'entities', type_='primary')
    op.create_primary_key('entities_pkey', 'entities', ['id'])
    op.create_foreign_key('mentions_entity_id_fkey', 'mentions', 'entities', ['entity_id'], ['id'], ondelete='CASCADE')
