"""keyed ids

A place for the sealed keys of an account. No row changes here: the ids are sealed when the first updated phone of an account connects
(orivyn/ids.py), so phones that are not updated yet go on until then.

Revision ID: 0003_keyed_ids
Revises: 0002
"""
import sqlalchemy as sa
from alembic import op

revision = '0003_keyed_ids'
down_revision = '0002'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('users', sa.Column('id_keys', sa.LargeBinary(), nullable=True))


def downgrade() -> None:
    # Without this column an older hub would take open ids again, next to the sealed ones.
    if op.get_bind().execute(sa.text('select 1 from users where id_keys is not null limit 1')).first():
        raise RuntimeError('An account has sealed ids. Restore a backup from before the update instead.')
    op.drop_column('users', 'id_keys')
