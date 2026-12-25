"""Preview whitening on synthetic images with known geometry, and on photos of people who don't exist."""

import io
from pathlib import Path

import numpy as np
import pytest
from PIL import Image, ImageDraw
from scipy import ndimage

from smileos.core.errors import BadRequest
from smileos.imaging.normalize import normalize_photo
from smileos.imaging.preview import lab_to_rgb, rgb_to_lab, tooth_mask, whiten

SKIN = (224, 180, 150)
LIPS = (190, 70, 80)
TEETH = (235, 222, 180)  # yellowish enamel


def _jpeg(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=95)
    return buf.getvalue()


def synthetic_smile() -> Image.Image:
    img = Image.new("RGB", (600, 600), SKIN)
    d = ImageDraw.Draw(img)
    d.ellipse((150, 260, 450, 400), fill=LIPS)  # lips
    d.ellipse((185, 290, 415, 370), fill=(40, 20, 20))  # mouth opening
    d.rectangle((200, 300, 400, 340), fill=TEETH)  # teeth
    d.ellipse((20, 20, 80, 60), fill=(245, 245, 240))  # a bright, low-chroma highlight far from the mouth
    return img


def test_lab_roundtrip():
    rgb = np.random.default_rng(0).uniform(0, 255, (16, 16, 3))
    assert np.allclose(lab_to_rgb(rgb_to_lab(rgb)), rgb, atol=0.5)


def test_mask_finds_teeth_and_ignores_far_highlights():
    rgb = np.asarray(synthetic_smile(), dtype=np.float64)
    mask = tooth_mask(rgb)
    assert mask[320, 300]  # middle of the teeth
    assert not mask[40, 50]  # bright highlight outside the mouth
    assert not mask[100, 300]  # skin


#: Three made-up people from apps/web/scripts/people, close up and with their whole face. In `-teeth.png`, a pixel's
#: value is the number of the tooth that it shows, so the right answer is known.
MOUTHS = Path(__file__).with_name("mouths")
LIGHT = {
    "good": (1, 1, 1),
    "dim": (0.35, 0.35, 0.35),
    "a warm bulb": (1.12, 0.95, 0.68),
    "a cool sky": (0.86, 0.97, 1.18),
}


@pytest.mark.parametrize("light", LIGHT)
@pytest.mark.parametrize("photo", sorted(f.stem for f in MOUTHS.glob("*.webp")))
def test_mask_covers_real_looking_teeth_on_any_skin_in_any_light(photo, light):
    rgb = np.asarray(Image.open(MOUTHS / f"{photo}.webp").convert("RGB")) / 255
    rgb = np.clip(rgb**2.2 * LIGHT[light], 0, 1) ** (1 / 2.2) * 255
    teeth = np.asarray(Image.open(MOUTHS / f"{photo}-teeth.png")) > 0
    lit = teeth & (rgb_to_lab(rgb)[..., 0] > 25)  # nobody can tell what's in full shadow

    mask = tooth_mask(rgb)
    assert (mask & lit).sum() / lit.sum() > 0.75  # most of every tooth
    assert (mask & ~teeth).sum() / mask.sum() < 0.05  # not the lips, and never an eye


@pytest.mark.parametrize("light", LIGHT)
@pytest.mark.parametrize("name", ["coffee", "gap", "urgent"])
def test_a_shut_mouth_has_no_teeth_to_whiten(name, light):
    face = np.asarray(Image.open(MOUTHS / f"{name}-face.webp").convert("RGB"))
    rows, columns = np.nonzero(np.asarray(Image.open(MOUTHS / f"{name}-face-teeth.png")))
    top, bottom = rows.min(), rows.max()
    # Take out the rows with teeth, so that the lips meet in a dark line.
    shut = np.concatenate([face[: top + 2], face[bottom - 1 :]]) / 255
    shut[top + 1 : top + 4, columns.min() - 12 : columns.max() + 12] *= 0.6
    assert not tooth_mask(np.clip(shut**2.2 * LIGHT[light], 0, 1) ** (1 / 2.2) * 255).any()


def test_whitening_keeps_the_shade_in_the_shade():
    photo = (MOUTHS / "gap-smile.webp").read_bytes()
    before, after = (
        rgb_to_lab(np.asarray(Image.open(io.BytesIO(image)).convert("RGB"), dtype=np.float64))
        for image in (photo, whiten(photo).image)
    )
    teeth = np.asarray(Image.open(MOUTHS / "gap-smile-teeth.png")) > 0
    lifted = after[..., 0] - before[..., 0]
    bright, dark = teeth & (before[..., 0] > 70), teeth & (before[..., 0] < 20)
    assert lifted[bright].mean() > 4
    assert lifted[dark].mean() < 2


@pytest.mark.parametrize("photo", sorted(f.stem for f in MOUTHS.glob("*.webp")))
def test_whitening_leaves_everything_but_the_teeth_exactly_as_it_was(photo):
    original = Image.open(MOUTHS / f"{photo}.webp").convert("RGB")
    untouched, whitened = io.BytesIO(), whiten((MOUTHS / f"{photo}.webp").read_bytes())
    original.save(untouched, format="JPEG", quality=90)
    before, after = (np.asarray(Image.open(io.BytesIO(b))).astype(int) for b in (untouched.getvalue(), whitened.image))
    # A JPEG is made of 16 pixel blocks, so a block without any tooth in or beside it has to come out the same.
    from_teeth = ndimage.distance_transform_edt(~tooth_mask(np.asarray(original, dtype=np.float64)))
    assert whitened.applied
    assert not (before != after).any(-1)[from_teeth > 24].any()


def test_whitening_reduces_yellow_only_inside_mask():
    original = synthetic_smile()
    result = whiten(_jpeg(original))
    assert result.applied
    assert 0.002 < result.mask_coverage < 0.25
    out = np.asarray(Image.open(io.BytesIO(result.image)), dtype=np.float64)
    src = np.asarray(original, dtype=np.float64)
    before_b, after_b = rgb_to_lab(src[320, 300])[2], rgb_to_lab(out[320, 300])[2]
    assert after_b < before_b - 5  # less yellow
    assert np.abs(out[100, 300] - src[100, 300]).max() < 8  # skin unchanged (JPEG noise only)


def test_no_mouth_means_no_preview():
    result = whiten(_jpeg(Image.new("RGB", (400, 400), (250, 250, 250))))
    assert not result.applied
    assert result.mask_coverage == 0


def test_normalize_strips_metadata_and_resizes():
    img = Image.new("RGB", (3000, 2000), SKIN)
    exif = Image.Exif()
    exif[0x8825] = {2: (12, 34, 56)}  # GPSInfo
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif)
    out = Image.open(io.BytesIO(normalize_photo(buf.getvalue(), max_side=1280)))
    assert max(out.size) == 1280
    assert not out.getexif()


@pytest.mark.parametrize("payload", [b"not an image", _jpeg(Image.new("RGB", (100, 100)))])
def test_normalize_rejects_bad_uploads(payload):
    with pytest.raises(BadRequest):
        normalize_photo(payload, max_side=1280)
