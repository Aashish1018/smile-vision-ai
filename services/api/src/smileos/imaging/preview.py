"""Smile preview: whitening confined to the teeth.

Classical color-space segmentation (NumPy + SciPy, no GPU, no model download):

1. Convert sRGB → CIE L*a*b*.
2. Lips, gums and skin are red (high a*). The mouth is the hole in them that shows the most
   bright, low-chroma pixels and has the reddest rim. This excludes background, eye whites and
   highlights. A small copy of the photo is enough for that, seen in neutral light.
3. Those pixels are surely teeth. The rest of a tooth is yellower, redder next to the gum, or
   in the shade of the lips, so everything in the opening that's close to their color counts.
4. Feather the mask. Inside it, enamel reflects a little more light and loses most of its
   yellow, so what's in the shade stays in the shade.

If no plausible tooth region is found, the original image is returned with `applied=False`.
The UI then says so instead of showing a whitened face. `tests/test_imaging.py` measures the mask on photos whose
every tooth is known.
"""

from __future__ import annotations

import io
from dataclasses import dataclass
from typing import cast

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

METHOD = "lab-mask-v2"

# D65 reference white
_XN, _YN, _ZN = 0.95047, 1.0, 1.08883
_M_RGB2XYZ = np.array(
    [[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]]
)
_M_XYZ2RGB = np.linalg.inv(_M_RGB2XYZ)


def _srgb_to_linear(c: np.ndarray) -> np.ndarray:
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def _linear_to_srgb(c: np.ndarray) -> np.ndarray:
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.clip(c, 0, None), 1 / 2.4) - 0.055)


def rgb_to_lab(rgb: np.ndarray, gain: np.ndarray | float = 1.0) -> np.ndarray:
    """`gain` is how much more light there would be, for all channels or each of them."""
    xyz = (_srgb_to_linear(rgb / 255.0) * gain) @ _M_RGB2XYZ.T
    xyz /= (_XN, _YN, _ZN)
    f = np.where(xyz > 216 / 24389, np.cbrt(xyz), (24389 / 27 * xyz + 16) / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], axis=-1)


def lab_to_rgb(lab: np.ndarray) -> np.ndarray:
    fy = (lab[..., 0] + 16) / 116
    fx = fy + lab[..., 1] / 500
    fz = fy - lab[..., 2] / 200
    f = np.stack([fx, fy, fz], axis=-1)
    xyz = np.where(f**3 > 216 / 24389, f**3, (116 * f - 16) / (24389 / 27)) * (_XN, _YN, _ZN)
    rgb = _linear_to_srgb(xyz @ _M_XYZ2RGB.T)
    return np.clip(rgb * 255.0, 0, 255)


@dataclass(frozen=True, slots=True)
class PreviewResult:
    image: bytes
    applied: bool
    mask_coverage: float
    method: str = METHOD


#: The shorter side of the copy that the mouth is looked for on, in pixels.
FIND_AT = 320
#: How red (a*) flesh is at least, from full lips to pale skin.
FLESH_REDS = (24, 20, 16, 12, 8)
#: How much redder the rim of a mouth is than the skin: 7 to 13 on our test photos, and at most 5 around anything else.
RIM = 6


def _mask_image(mask: np.ndarray) -> Image.Image:
    return Image.fromarray((mask * 255).astype(np.uint8), mode="L")


def _label(mask: np.ndarray) -> tuple[np.ndarray, int]:
    return cast(tuple[np.ndarray, int], ndimage.label(mask))


def _box(labels: np.ndarray, index: int) -> tuple[slice, slice]:
    return cast(tuple[slice, slice], ndimage.find_objects(labels)[index])


def _wider(mask: np.ndarray, by: int = 1) -> np.ndarray:
    return np.asarray(ndimage.binary_dilation(mask, iterations=by), dtype=bool)


def _daylight(rgb: np.ndarray) -> np.ndarray:
    """What it takes to see a photo as if it had been taken in good, neutral light. What shines most counts as white,
    within reason: a bulb is warm and a room is dim, but a photo without anything white in it stays as it is."""
    white = np.maximum(np.percentile(_srgb_to_linear(rgb / 255.0), 99, axis=(0, 1)), 0.001)
    return np.clip(0.8 / white.mean(), 1, 5) / np.clip(white / white.mean(), 0.6, 1.5)


def _opening(lab: np.ndarray) -> np.ndarray | None:
    """Where the mouth is open: the hole in the red of lips, gums and skin that shows the most teeth.

    How red that is depends on the person, so a few levels are tried. An eye, a shiny forehead or a wall can look like
    teeth in a hole as well, but nothing on a face has a rim as red as lips and gums. If nothing closes around the
    mouth, e.g. in profile shots, it isn't guessed."""
    teeth, light, red = _surely_teeth(lab), lab[..., 0], lab[..., 1]
    solid = (light > 15) & (light < 88)
    skin = red[solid & (red > 5)]
    if not skin.size:
        return None
    as_red_as_lips = np.median(skin) + RIM
    radius = max(2, int(min(teeth.shape) * 0.02))
    disk = np.hypot(*np.ogrid[-radius : radius + 1, -radius : radius + 1]) <= radius
    mouths: list[tuple[float, np.ndarray]] = []
    for level in FLESH_REDS:
        flesh = solid & (red > level)
        # Closing joins the corners of the mouth.
        closed = np.asarray(ndimage.binary_closing(flesh, structure=disk), dtype=bool)
        holes, n = _label(np.asarray(ndimage.binary_fill_holes(closed), dtype=bool) & ~flesh)
        if n == 0:
            continue
        shown = ndimage.sum_labels(teeth, holes, index=np.arange(1, n + 1))
        for i in np.argsort(shown)[::-1][:3]:
            if shown[i] == 0:
                break
            hole = holes == i + 1
            rim = _wider(hole, 5) & ~_wider(hole)
            if red[rim].mean() > as_red_as_lips:
                mouths.append((float(shown[i]), hole))
                break
    if not mouths:
        return None
    # The tightest of those that show the teeth: a wider one lets in the shine on the lips.
    most = max(shown for shown, _ in mouths)
    return min((hole for shown, hole in mouths if shown > most * 0.85), key=np.sum)


def _surely_teeth(lab: np.ndarray) -> np.ndarray:
    """Calibrated on sample photos: teeth sit near a*≈0, skin at a*≈10-25, lips at a*≥25."""
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    return (L > 58) & (a < 7) & (b > -6) & (b < 32) & (np.hypot(a, b) < 30)


def tooth_mask(rgb: np.ndarray) -> np.ndarray:
    mask = np.zeros(rgb.shape[:2], dtype=bool)
    step = max(1, round(min(mask.shape) / FIND_AT))
    small = rgb[::step, ::step]
    gain = _daylight(small)
    opening = _opening(rgb_to_lab(small, gain))
    if opening is None:
        return mask
    # One step wider, so that the small copy doesn't cut into the edge of a tooth.
    region = _wider(opening).repeat(step, 0).repeat(step, 1)[: mask.shape[0], : mask.shape[1]]
    box = _box(region.astype(np.int8), 0)
    lab, region = rgb_to_lab(rgb[box], gain), region[box]

    # Specks are reflections or noise.
    sure = _substantial(_surely_teeth(lab) & region)
    if not sure.any():
        return mask
    typical = np.median(lab[sure], axis=0)
    share, off = lab[..., 0] / typical[0], lab - typical
    # Wider limits find a little more of the teeth and twice as much of the gums, and pale gums look worse.
    close = region & (share > 0.42) & (off[..., 1] < 9) & (off[..., 2] < 20)
    alike = _substantial(sure | (close & (share > 0.5)))
    teeth = np.asarray(ndimage.binary_fill_holes(ndimage.binary_propagation(alike, mask=close | sure)), dtype=bool)
    # The shine on a shut lip can start out as white as a tooth, but from there it spreads into the red.
    if np.median(lab[teeth][:, 1]) < 6:
        mask[box] = teeth
    return mask


def _substantial(mask: np.ndarray) -> np.ndarray:
    """Without the blobs that are small next to the biggest one."""
    labels, n = _label(mask)
    if n == 0:
        return mask
    sizes = ndimage.sum_labels(mask, labels, index=np.arange(1, n + 1))
    return np.isin(labels, np.flatnonzero(sizes >= sizes.max() * 0.05) + 1)


def whiten(jpeg_bytes: bytes, *, strength: float = 1.0) -> PreviewResult:
    img = Image.open(io.BytesIO(jpeg_bytes)).convert("RGB")
    rgb = np.asarray(img, dtype=np.float64)
    mask = tooth_mask(rgb)
    coverage = float(mask.mean())

    # A real mouth covers a small but non-trivial part of a smile photo.
    if not 0.002 <= coverage <= 0.25:
        return PreviewResult(image=jpeg_bytes, applied=False, mask_coverage=round(coverage, 4))

    # Only the mouth changes, so only the mouth is worked on.
    ys, xs = _box(mask.astype(np.int8), 0)
    box = slice(max(0, ys.start - 8), ys.stop + 8), slice(max(0, xs.start - 8), xs.stop + 8)
    soft = np.asarray(_mask_image(mask[box]).filter(ImageFilter.GaussianBlur(2)), dtype=np.float64)[..., None] / 255.0
    lab = rgb_to_lab(rgb[box])
    target = np.stack([(lab[..., 0] + 16) * 1.07 - 16, lab[..., 1] * 0.6, lab[..., 2] * 0.42], axis=-1)
    out = rgb.copy()
    out[box] = lab_to_rgb(lab + (target - lab) * soft * strength)

    buf = io.BytesIO()
    # Rounded, not cut off: the trip through Lab lands a hair below some values, which darkened the lips by a shade.
    Image.fromarray(np.rint(out).astype(np.uint8)).save(buf, format="JPEG", quality=90)
    return PreviewResult(image=buf.getvalue(), applied=True, mask_coverage=round(coverage, 4))
