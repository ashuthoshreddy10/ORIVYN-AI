"""keyed ids

A place for the sealed keys of an account. No row changes here: the ids are sealed when the first updated phone of an account connects
(orivyn/ids.py), so phones that are not updated yet go on until then.

Two columns get another name, to keep an older hub out that is started without the migration step. It would take open ids again next to the
sealed ones, and hand sealed ones to apps that do not know them. Its server reads the phone's row (`devices`) for every request that needs a
sign-in, and its worker reads the account. Both fail there, before anything is read or written.

Revision ID: 0004
Revises: 0003
"""
import sqlalchemy as sa
from alembic import op

revision = '0004'
down_revision = '0003'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('users', sa.Column('id_keys', sa.LargeBinary(), nullable=True))
    op.alter_column('users', 'seq', new_column_name='sync_seq')
    op.alter_column('devices', 'last_seen_at', new_column_name='seen_at')


def downgrade() -> None:
    # Without this column an older hub would take open ids again, next to the sealed ones.
    if op.get_bind().execute(sa.text('select 1 from users where id_keys is not null limit 1')).first():
        raise RuntimeError('An account has sealed ids. Restore a backup from before the update instead.')
    op.alter_column('devices', 'seen_at', new_column_name='last_seen_at')
    op.alter_column('users', 'sync_seq', new_column_name='seq')
    op.drop_column('users', 'id_keys')
