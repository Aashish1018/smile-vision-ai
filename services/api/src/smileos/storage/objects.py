"""Private object storage for patient photos.

Objects are never publicly addressable. They're streamed through authorised API routes. On a computer with a
disk they're files. Where the host keeps no files they're in a private bucket, whose own rule deletes them even while
the app is switched off, or rows in the database: at most a few hundred KB each, and deleted with their scan.
"""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any, Protocol

from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from smileos.core.config import Settings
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


class BucketObjectStore:
    """Amazon S3. The keys come from the role that the server runs as, so there's none to keep."""

    def __init__(self, bucket: str) -> None:
        import boto3

        self._s3: Any = boto3.client("s3")
        self._bucket = bucket

    async def put(self, key: str, data: bytes) -> None:
        await asyncio.to_thread(self._s3.put_object, Bucket=self._bucket, Key=key, Body=data)

    async def get(self, key: str) -> bytes:
        def _read() -> bytes:
            try:
                return self._s3.get_object(Bucket=self._bucket, Key=key)["Body"].read()
            except self._s3.exceptions.NoSuchKey:
                raise FileNotFoundError(key) from None

        return await asyncio.to_thread(_read)

    async def delete_prefix(self, prefix: str) -> None:
        def _delete() -> None:
            for page in self._s3.get_paginator("list_objects_v2").paginate(Bucket=self._bucket, Prefix=f"{prefix}/"):
                if found := page.get("Contents"):
                    gone = self._s3.delete_objects(
                        Bucket=self._bucket, Delete={"Objects": [{"Key": o["Key"]} for o in found], "Quiet": True}
                    )
                    if errors := gone.get("Errors"):  # it answers 200 even if it kept some
                        raise OSError(f"{len(errors)} photos weren't deleted: {errors[0].get('Code')}")

        await asyncio.to_thread(_delete)


def object_store(settings: Settings, sm: async_sessionmaker[AsyncSession]) -> ObjectStore:
    if settings.photos_in == "bucket" and settings.photos_bucket:
        return BucketObjectStore(settings.photos_bucket)
    return PgObjectStore(sm) if settings.photos_in == "database" else LocalObjectStore(settings.data_dir / "objects")
