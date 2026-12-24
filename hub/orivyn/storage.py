"""Attachment bytes on disk, each file sealed with AES-256-GCM.

The attachment id is bound in as associated data, so a file cannot be swapped
for another one. Paths are built only from UUIDs, never from user input.
"""
import os
import shutil
import uuid
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .config import settings
from .security import derive_key


def _path(user_id: uuid.UUID, attachment_id: uuid.UUID) -> Path:
    return settings().data_dir / "files" / str(user_id) / f"{attachment_id}.bin"


def put(user_id: uuid.UUID, attachment_id: uuid.UUID, data: bytes) -> None:
    path = _path(user_id, attachment_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    nonce = os.urandom(12)
    tmp = path.with_suffix(f".{uuid.uuid4().hex}.tmp")
    tmp.write_bytes(nonce + AESGCM(derive_key("files")).encrypt(nonce, data, attachment_id.bytes))
    tmp.replace(path)


def get(user_id: uuid.UUID, attachment_id: uuid.UUID) -> bytes | None:
    try:
        raw = _path(user_id, attachment_id).read_bytes()
    except FileNotFoundError:
        return None
    return AESGCM(derive_key("files")).decrypt(raw[:12], raw[12:], attachment_id.bytes)


def delete(user_id: uuid.UUID, attachment_id: uuid.UUID) -> None:
    _path(user_id, attachment_id).unlink(missing_ok=True)


def delete_user(user_id: uuid.UUID) -> None:
    folder = settings().data_dir / "files" / str(user_id)
    if folder.exists():
        shutil.rmtree(folder)
