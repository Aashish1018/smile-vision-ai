"""A photo-real try-on, for whoever asks for it with their own key. Neither the photo nor the picture is kept."""

from __future__ import annotations

from collections.abc import Sequence

from pydantic import SecretStr

from smileos.container import Container
from smileos.core.errors import Conflict
from smileos.core.security import Principal
from smileos.painting.canvas import paint
from smileos.painting.looks import Look
from smileos.services.scans import dentist_first
from smileos.vision.measured import Outline


async def paint_look(
    c: Container, principal: Principal, photo: bytes, teeth: Sequence[Outline], look: Look, key: SecretStr
) -> bytes:
    if await dentist_first(c, principal):
        raise Conflict("Something in your photo should be seen by a dentist first, so looks can wait")
    return await paint(photo, teeth, look, c.painter, key)
