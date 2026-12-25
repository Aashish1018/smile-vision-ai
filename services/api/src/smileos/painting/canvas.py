"""What may change in a photo when a model paints a treatment on it, and the checks that nothing else did.

A model that paints can make anything up. So it never decides what somebody gets to see:

1. The phone sends the part of the photo around the mouth, and the outline of every tooth in it.
2. The model may paint on the teeth and a few millimetres around them, which is what the mask says.
3. If anything else changed in what comes back, it's another picture, and nobody gets to see it.
4. The colour goes back to what the treatment can do: braces don't whiten, and cleaning does only a little.
5. Only the painted teeth are returned, see-through all around. The phone lays them over its own photo.
"""

from __future__ import annotations

import asyncio
import io
from collections.abc import Sequence
from dataclasses import dataclass, replace
from itertools import pairwise

import numpy as np
from PIL import Image, ImageDraw
from pydantic import SecretStr
from scipy import ndimage

from smileos.core.errors import AppError, BadRequest
from smileos.imaging.normalize import open_photo
from smileos.imaging.preview import daylight, lab_to_rgb, rgb_to_lab
from smileos.painting.looks import Look, words_for
from smileos.painting.painter import Painter
from smileos.vision.measured import Outline


class OtherPicture(AppError):
    status_code = 502
    code = "other_picture"
    public_message = (
        "More changed in the picture that came back than this treatment can do, so we don't show it. "
        "Google charges for it all the same"
    )


#: A little less than what Google calls 1K, because it bills whatever is bigger as 2K. Few photos have more for a mouth.
PIXELS = 0.92 * 1024 * 1024
#: Google takes no picture that's lower or narrower than this.
SHORTEST = 512

# Lengths in parts of a tooth's size, which is about 8 mm.
_GAP = 0.5  # a gap between teeth is painted over if it's up to twice this wide
_AROUND = 0.3  # how far around the teeth there may be paint, because gums move along with them
_SOFT = 0.12  # over this length the painting fades into the photo
_RING = 0.6  # what's this close to the painting shows whether it's still the same picture
_A_GAP = 0.2  # teeth that are further apart than this have a gap between them
_EDGE = 0.08  # edges are compared this blurred, so that a millimetre doesn't matter

#: The front teeth of both rows, in the order in which they stand.
_FRONT = ((13, 12, 11, 21, 22, 23), (43, 42, 41, 31, 32, 33))

#: How alike the surroundings are, and the edges of teeth that have to stay where they are: 1 is the same. Tried on
#: three made-up mouths: a picture that slipped by 2% of its width gets 0.87 at most, one that only got lighter 1.0.
#: Teeth that were painted anew where they are get 0.7 or more, and those that moved by 1.5 mm less than 0.6. What
#: Google really sent back got 0.98 to 1.0 around the teeth, 0.90 for a cleaning, and 0.55 where it had moved teeth.
_SAME_PICTURE = 0.93
_SAME_PLACES = 0.6

#: How much lighter and less yellow a treatment makes teeth at most, in CIE Lab. A cleaning changed the colour of real
#: teeth by 1.0 on average, and strong whitening by 8 (sources: apps/web/src/tryon/recolour.ts). Veneers aren't in
#: here, because they have a colour of their own.
_AT_MOST = {Look.STRAIGHT: (0, 0), Look.CLOSED: (0, 0), Look.CLEANED: (1.5, 2), Look.WHITER: (5, 7)}
#: These change the colour and nothing else.
_STAY = {Look.CLEANED, Look.WHITER}


@dataclass(frozen=True, slots=True)
class _Canvas:
    photo: np.ndarray
    teeth: np.ndarray  # where they are now
    mask: np.ndarray  # where there may be paint
    tooth: float  # the size of one, in pixels


async def paint(photo: bytes, teeth: Sequence[Outline], look: Look, painter: Painter, key: SecretStr) -> bytes:
    """The teeth in this look, as a picture of the photo's shape that's see-through everywhere else."""
    canvas = await asyncio.to_thread(_prepare, photo, teeth, look)
    answer = await painter.paint(photo=_png(canvas.photo), mask=_png(canvas.mask), words=words_for(look), key=key)
    return await asyncio.to_thread(_finish, canvas, answer, look)


def _prepare(raw: bytes, outlines: Sequence[Outline], look: Look) -> _Canvas:
    photo = open_photo(raw, least=64)
    scale = (PIXELS / (photo.width * photo.height)) ** 0.5
    size = (round(photo.width * scale), round(photo.height * scale))
    if min(size) < SHORTEST:
        raise BadRequest("This part of the photo is too narrow to paint on.")
    lines = [np.array(o.line) * size for o in outlines]
    areas = [a for line in lines if (a := _area(line)) > PIXELS / 10_000]
    if not areas:
        raise BadRequest("We can't find any teeth in this photo.")
    tooth = float(np.median(areas)) ** 0.5
    treated = _treated({o.fdi: line for o, line in zip(outlines, lines, strict=True) if o.fdi}, look, tooth)
    chosen = [line for o, line in zip(outlines, lines, strict=True) if treated is None or o.fdi in treated]
    teeth = _drawn(chosen, size)
    mask = _shrunk(_grown(teeth, (_GAP + _AROUND) * tooth), _GAP * tooth)
    if treated:  # the others stay as they are
        mask &= ~_drawn([line for o, line in zip(outlines, lines, strict=True) if o.fdi not in treated], size) | teeth
    return _Canvas(np.asarray(photo.resize(size, Image.Resampling.LANCZOS)), teeth, mask, tooth)


def _treated(lines: dict[int, np.ndarray], look: Look, tooth: float) -> set[int] | None:
    """The numbers of the teeth that this treatment is for. None if it's for all of them, or if we can't tell."""
    if look == Look.VENEERS:
        return {fdi for fdi in lines if fdi // 10 in (1, 2) and fdi % 10 <= 5} or None
    if look != Look.CLOSED:
        return None
    pairs = [(a, b) for row in _FRONT for a, b in pairwise(row) if a in lines and b in lines]
    beside = {fdi for a, b in pairs if _apart(lines[a], lines[b]) > _A_GAP * tooth for fdi in (a, b)}
    if not beside:
        raise BadRequest("We don't see a gap between your front teeth, so there's nothing to close.")
    return beside


def _finish(canvas: _Canvas, answer: bytes, look: Look) -> bytes:
    high, wide = canvas.mask.shape
    try:
        picture = open_photo(answer, least=SHORTEST // 2)
    except BadRequest as exc:
        raise OtherPicture(detail=f"painting: no picture ({exc})") from exc
    if abs(picture.width * high / (picture.height * wide) - 1) > 0.02:
        raise OtherPicture(detail=f"painting: {picture.size} instead of {wide}x{high}")
    painted = np.asarray(picture.resize((wide, high), Image.Resampling.LANCZOS), dtype=np.float64)

    # Only what's near the mask has to be looked at.
    reach = round(_RING * canvas.tooth) + 2
    y, x = (slice(max(0, int(i.min()) - reach), int(i.max()) + reach) for i in np.nonzero(canvas.mask))
    here = replace(canvas, photo=canvas.photo[y, x], teeth=canvas.teeth[y, x], mask=canvas.mask[y, x])
    before, after = rgb_to_lab(here.photo), rgb_to_lab(painted[y, x])
    _check(here, before[..., 0], after[..., 0], look)
    painted[y, x] = _in_a_fair_colour(here, before, after, look)
    covers = np.zeros((high, wide))
    covers[y, x] = np.clip(_depth(here.mask) / (_SOFT * here.tooth), 0, 1)
    out = io.BytesIO()
    _image(np.dstack([painted, covers * 255])).save(out, format="WEBP", quality=92)
    return out.getvalue()


def _check(here: _Canvas, before: np.ndarray, after: np.ndarray, look: Look) -> None:
    """Compares how light two pictures are. It's the same photo if what's around the teeth is where it was."""
    ring = _grown(here.mask, _RING * here.tooth) & ~here.mask
    same = _alike(ndimage.gaussian_filter(before, 2), ndimage.gaussian_filter(after, 2), ring)
    if same < _SAME_PICTURE:
        raise OtherPicture(detail=f"painting: the surroundings changed ({same:.2f})")
    if look in _STAY:
        blur = _EDGE * here.tooth
        stayed = _alike(_edges(before, blur), _edges(after, blur), here.mask)
        if stayed < _SAME_PLACES:
            raise OtherPicture(detail=f"painting: the teeth moved ({stayed:.2f})")


def _in_a_fair_colour(here: _Canvas, before: np.ndarray, after: np.ndarray, look: Look) -> np.ndarray:
    """The painted teeth, no lighter than the treatment makes them. The gums between them stay as painted."""
    if look not in _AT_MOST:
        return lab_to_rgb(after)
    lighter, less_yellow = _AT_MOST[look]
    _, red, yellow = np.moveaxis(rgb_to_lab(lab_to_rgb(after), daylight(here.photo)), -1, 0)
    enamel = (red < 0.45 * yellow + 11).astype(np.float64)  # never as red as gums, like in apps/web/src/teeth/find.ts
    weight = ndimage.gaussian_filter(enamel, _EDGE * here.tooth / 2) * after[..., 0] / 100  # less in the shade
    was = np.median(before[here.teeth], axis=0)
    for _ in range(4):  # each time most of what's left
        change = np.median(after[here.teeth], axis=0) - was
        too_much = change - np.clip(change, (0, 0, -less_yellow), (lighter, 0, 0))
        after = after - too_much * weight[..., None]
    return lab_to_rgb(after)


def _drawn(lines: Sequence[np.ndarray], size: tuple[int, int]) -> np.ndarray:
    image = Image.new("1", size)
    for line in lines:
        ImageDraw.Draw(image).polygon([(x, y) for x, y in line.tolist()], fill=1)
    return np.asarray(image)


def _area(line: np.ndarray) -> float:
    x, y = line.T
    return abs(float(x @ np.roll(y, 1) - y @ np.roll(x, 1))) / 2


def _apart(one: np.ndarray, other: np.ndarray) -> float:
    """The shortest way from one outline to the other."""
    a, b = (np.concatenate([o + (np.roll(o, -1, axis=0) - o) * t for t in (0, 0.25, 0.5, 0.75)]) for o in (one, other))
    return float(np.sqrt(((a[:, None] - b[None]) ** 2).sum(axis=-1)).min())


def _depth(mask: np.ndarray) -> np.ndarray:
    """How far it is from every spot to the edge of the mask."""
    return np.asarray(ndimage.distance_transform_edt(mask))


def _grown(mask: np.ndarray, by: float) -> np.ndarray:
    return _depth(~mask) <= by


def _shrunk(mask: np.ndarray, by: float) -> np.ndarray:
    return _depth(mask) > by


def _edges(light: np.ndarray, blur: float) -> np.ndarray:
    soft = ndimage.gaussian_filter(light, blur)
    return np.hypot(ndimage.sobel(soft, 0), ndimage.sobel(soft, 1))


def _alike(a: np.ndarray, b: np.ndarray, where: np.ndarray) -> float:
    """How well two pictures go together there: 1 if one is only lighter than the other, 0 if they share nothing."""
    a, b = a[where] - a[where].mean(), b[where] - b[where].mean()
    size = float(np.sqrt((a * a).sum() * (b * b).sum()))
    return float((a * b).sum()) / size if size > 1e-6 else 0.0


def _image(pixels: np.ndarray) -> Image.Image:
    if pixels.dtype == bool:
        return Image.fromarray(pixels.astype(np.uint8) * 255)
    return Image.fromarray(np.clip(np.round(pixels), 0, 255).astype(np.uint8))


def _png(pixels: np.ndarray) -> bytes:
    out = io.BytesIO()
    _image(pixels).save(out, format="PNG", compress_level=3)
    return out.getvalue()
