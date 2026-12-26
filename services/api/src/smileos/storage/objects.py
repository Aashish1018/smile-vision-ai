"""Private object storage for patient photos.

Objects are never publicly addressable. They're streamed through authorised API routes. On a computer with a
disk they're files. Where the host keeps no files, such as Cloud Run, they're rows in the database: at most a few
hundred KB each, and deleted with their scan.
"""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Protocol

from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from smileos.db.models import StoredObject


class ObjectStore(Protocol):
    async def put(self, key: str, data: bytes) -> None: ...
    async def get(self, key: str) -> bytes: ...
    async def delete_prefix(self, prefix: str) -> None: ...


class LocalObjectStore:
    def __init__(self, root: Path) -> None:
        self.root = root.resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def _path(self, key: str) -> Path:
        p = (self.root / key).resolve()
        if not p.is_relative_to(self.root):
            raise ValueError("invalid object key")
        return p

    async def put(self, key: str, data: bytes) -> None:
        p = self._path(key)
        await asyncio.to_thread(lambda: (p.parent.mkdir(parents=True, exist_ok=True), p.write_bytes(data)))

    async def get(self, key: str) -> bytes:
        return await asyncio.to_thread(self._path(key).read_bytes)

    async def delete_prefix(self, prefix: str) -> None:
        import shutil

        p = self._path(prefix)
        await asyncio.to_thread(lambda: shutil.rmtree(p, ignore_errors=True))


class PgObjectStore:
    def __init__(self, sessionmaker: async_sessionmaker[AsyncSession]) -> None:
        self._sm = sessionmaker

    async def put(self, key: str, data: bytes) -> None:
        row = insert(StoredObject).values(key=key, data=data)
        async with self._sm.begin() as session:
            await session.execute(row.on_conflict_do_update(index_elements=["key"], set_={"data": row.excluded.data}))

    async def get(self, key: str) -> bytes:
        async with self._sm() as session:
            found = await session.get(StoredObject, key)
        if found is None:
            raise FileNotFoundError(key)
        return found.data

    async def delete_prefix(self, prefix: str) -> None:
        inside = StoredObject.key.startswith(f"{prefix}/", autoescape=True)
        async with self._sm.begin() as session:
            await session.execute(delete(StoredObject).where(inside))
