"""A try-on that a model paints. Whatever it sends back, only what the treatment can change may change."""

import base64
import io
import json
from collections.abc import Callable
from typing import Any

import httpx2
import numpy as np
import pytest
from PIL import Image
from pydantic import SecretStr
from scipy import ndimage

from smileos.core.errors import AppError, BadRequest
from smileos.imaging.preview import lab_to_rgb, rgb_to_lab
from smileos.llm.faults import YourAIFailed
from smileos.painting.canvas import OtherPicture, paint
from smileos.painting.looks import WORDS, Look
from smileos.painting.painter import GeminiPainter, NothingPainted
from smileos.vision.measured import Outline
from tests.hosts import FakeHosts, all_logs, fails_with
from tests.test_imaging import MOUTHS

KEY = SecretStr("AIza-a-key-that-nobody-may-see")
PEOPLE = ("coffee", "gap", "urgent")
Does = Callable[[np.ndarray, np.ndarray], np.ndarray]


def png(rgb: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(np.clip(np.round(rgb), 0, 255).astype(np.uint8)).save(buf, format="PNG")
    return buf.getvalue()


def picture(data: bytes) -> np.ndarray:
    return np.asarray(Image.open(io.BytesIO(data)).convert("RGB"), dtype=np.float64)


def mouth(name: str) -> tuple[bytes, list[Outline]]:
    """What the phone sends of somebody we made up: the part around their mouth, and where every tooth is."""
    numbers = np.asarray(Image.open(MOUTHS / f"{name}-smile-teeth.png"))
    high, wide = numbers.shape
    outlines = []
    for fdi in np.unique(numbers[numbers > 0]):
        y, x = np.nonzero((numbers == fdi) & ~ndimage.binary_erosion(numbers == fdi))
        round_the_tooth = np.argsort(np.arctan2(y - y.mean(), x - x.mean()))
        if len(x) < 24:
            continue  # hardly any of it shows
        line = [(x[i] / wide, y[i] / high) for i in round_the_tooth[:: max(1, len(x) // 40 + 1)]]
        outlines.append(Outline(fdi=int(fdi), line=line))
    return (MOUTHS / f"{name}-smile.webp").read_bytes(), outlines


class FakePainter:
    """Does to a picture what a test tells it to, and remembers what it was asked."""

    def __init__(self, does: Does = lambda photo, mask: photo) -> None:
        self.does = does
        self.asked: list[dict[str, Any]] = []

    async def paint(self, *, photo: bytes, mask: bytes, words: str, key: SecretStr) -> bytes:
        self.asked.append({"photo": photo, "mask": mask, "words": words, "key": key})
        return png(self.does(picture(photo), np.asarray(Image.open(io.BytesIO(mask))) > 127))


async def painted(name: str, look: Look, does: Does) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The mouth before and after in CIE Lab, and how much of the painting covers it, in the size that was painted."""
    photo, teeth = mouth(name)
    painter = FakePainter(does)
    over = Image.open(io.BytesIO(await paint(photo, teeth, look, painter, KEY)))
    before = picture(painter.asked[0]["photo"])
    covers = np.asarray(over.getchannel("A"), dtype=np.float64) / 255
    after = before + (np.asarray(over.convert("RGB")) - before) * covers[..., None]
    return rgb_to_lab(before), rgb_to_lab(after), covers


def teeth_of(name: str, shape: tuple[int, ...]) -> np.ndarray:
    numbers = Image.open(MOUTHS / f"{name}-smile-teeth.png").resize(shape[1::-1], Image.Resampling.NEAREST)
    return np.asarray(numbers) > 0


def lighter(by: float, less_yellow: float = 0) -> Does:
    """Every tooth that much lighter and less yellow in the light, and less so in the shade."""

    def does(photo: np.ndarray, mask: np.ndarray) -> np.ndarray:
        lab = rgb_to_lab(photo)
        return np.where(mask[..., None], lab_to_rgb(lab + lab[..., :1] / 70 * (by, 0, -less_yellow)), photo)

    return does


def moved(by: float) -> Does:
    """Every tooth further to the right, by this share of the picture's width."""
    return lambda photo, mask: np.where(mask[..., None], np.roll(photo, round(by * photo.shape[1]), axis=1), photo)


def colour(lab: np.ndarray, teeth: np.ndarray) -> np.ndarray:
    return np.median(lab[teeth], axis=0)


# --- What comes back (the laws about it are in test_safety_laws.py) --------------------------------


async def test_veneers_leave_the_lower_teeth_alone():
    _, _, covers = await painted("coffee", Look.VENEERS, lambda photo, mask: photo)
    numbers = Image.open(MOUTHS / "coffee-smile-teeth.png").resize(covers.shape[::-1], Image.Resampling.NEAREST)
    row = np.asarray(numbers) // 10
    assert (covers[(row == 1) | (row == 2)] > 0.9).mean() > 0.75
    assert (covers[row >= 3] > 0).mean() < 0.05


async def test_a_closed_gap_changes_only_the_two_teeth_beside_it():
    """Google straightened the lower teeth along the way when it was allowed to paint on all of them."""
    _, _, covers = await painted("gap", Look.CLOSED, lambda photo, mask: photo)
    numbers = Image.open(MOUTHS / "gap-smile-teeth.png").resize(covers.shape[::-1], Image.Resampling.NEAREST)
    paint_on = {fdi: (covers[np.asarray(numbers) == fdi] > 0.9).mean() for fdi in (12, 11, 21, 22, 42, 41, 31, 32)}
    assert {fdi for fdi, share in paint_on.items() if share > 0.5} == {11, 21, 41, 31}
    assert all(share < 0.05 for fdi, share in paint_on.items() if fdi not in (11, 21, 41, 31))


async def test_where_there_is_no_gap_nobody_pays_for_closing_one():
    photo, teeth = mouth("coffee")
    painter = FakePainter()
    with pytest.raises(BadRequest, match="gap"):
        await paint(photo, teeth, Look.CLOSED, painter, KEY)
    assert not painter.asked


@pytest.mark.parametrize(
    ("name", "does"),
    [
        *((n, lambda photo, mask: np.roll(photo, round(photo.shape[1] * 0.02), axis=1)) for n in PEOPLE),
        ("gap", lambda photo, mask: np.roll(photo, round(photo.shape[0] * 0.03), axis=0)),
        ("gap", lambda photo, mask: photo[30:-30, 40:-40]),  # closer up
        ("gap", lambda photo, mask: photo[:, ::-1]),
        ("gap", lambda photo, mask: np.full_like(photo, 128)),
        ("gap", lambda photo, mask: photo[: photo.shape[0] // 2]),
    ],
)
async def test_another_picture_is_never_shown(name, does):
    photo, teeth = mouth(name)
    with pytest.raises(OtherPicture):
        await paint(photo, teeth, Look.STRAIGHT, FakePainter(does), KEY)


async def test_an_answer_that_is_no_picture_is_never_shown():
    class Writer(FakePainter):
        async def paint(self, **_) -> bytes:
            return b"I can't help with that."

    photo, teeth = mouth("gap")
    with pytest.raises(OtherPicture):
        await paint(photo, teeth, Look.STRAIGHT, Writer(), KEY)


async def test_the_same_picture_in_another_size_is_fine():
    photo, teeth = mouth("gap")
    twice = FakePainter(lambda photo, mask: ndimage.zoom(photo, (2, 2, 1), order=1))
    over = Image.open(io.BytesIO(await paint(photo, teeth, Look.STRAIGHT, twice, KEY)))
    assert over.size == Image.open(io.BytesIO(twice.asked[0]["photo"])).size


@pytest.mark.parametrize(("look", "at_most"), [(Look.CLEANED, 3), (Look.WHITER, 9)])
@pytest.mark.parametrize("name", PEOPLE)
async def test_teeth_get_only_as_light_as_the_treatment_makes_them(name, look, at_most):
    before, after, _ = await painted(name, look, lighter(20, less_yellow=15))
    teeth = teeth_of(name, before.shape)
    change = colour(after, teeth) - colour(before, teeth)
    assert change[0] > 0.5
    assert np.linalg.norm(change) < at_most


async def test_whitening_isnt_made_stronger_than_it_was_painted():
    before, after, _ = await painted("coffee", Look.WHITER, lighter(2))
    teeth = teeth_of("coffee", before.shape)
    assert (colour(after, teeth) - colour(before, teeth))[0] == pytest.approx(2, abs=0.6)


# --- What is asked, and what isn't kept ----------------------------------------------------------


@pytest.mark.parametrize("look", Look)
async def test_the_words_are_ours_and_every_look_has_its_own(look):
    photo, teeth = mouth("gap")
    painter = FakePainter()
    await paint(photo, teeth, look, painter, KEY)
    asked = painter.asked[0]["words"]
    assert WORDS[look] in asked
    assert not any(words in asked for other, words in WORDS.items() if other != look)


async def test_the_mask_fits_the_photo_and_is_black_and_white():
    photo, teeth = mouth("gap")
    painter = FakePainter()
    await paint(photo, teeth, Look.STRAIGHT, painter, KEY)
    sent, mask = (Image.open(io.BytesIO(painter.asked[0][k])) for k in ("photo", "mask"))
    assert sent.format == mask.format == "PNG" and sent.size == mask.size
    assert min(sent.size) >= 512 and set(np.unique(np.asarray(mask))) == {0, 255}
    assert np.prod(np.ceil(np.array(sent.size) / 32)) <= 1024  # or Google bills it as the next bigger size
    assert not sent.getexif() and not sent.info  # no place, no time


async def test_a_photo_without_teeth_isnt_painted():
    photo, _ = mouth("gap")
    painter = FakePainter()
    for teeth in ([], [Outline(fdi=None, line=[(0.5, 0.5), (0.5, 0.5), (0.5, 0.5)])]):
        with pytest.raises(BadRequest):
            await paint(photo, teeth, Look.STRAIGHT, painter, KEY)
    with pytest.raises(BadRequest):
        await paint(b"no photo", mouth("gap")[1], Look.STRAIGHT, painter, KEY)
    assert not painter.asked


# --- Google --------------------------------------------------------------------------------------


def gemini(answer: Callable[[httpx2.Request], httpx2.Response]) -> GeminiPainter:
    return GeminiPainter(httpx2.AsyncClient(transport=httpx2.MockTransport(answer)))


def an_answer(*content: dict[str, Any]) -> dict[str, Any]:
    return {
        "status": "completed",
        "steps": [
            {"type": "thought", "content": [{"type": "image", "data": base64.b64encode(b"a sketch").decode()}]},
            {"type": "model_output", "content": list(content)},
        ],
        "usage": {"total_tokens": 2400},
    }


async def ask(painter: GeminiPainter) -> bytes:
    return await painter.paint(photo=b"photo", mask=b"mask", words="Only the teeth.", key=KEY)


async def test_google_gets_the_photo_the_mask_and_our_words_and_keeps_nothing():
    asked: list[httpx2.Request] = []

    def answer(request: httpx2.Request) -> httpx2.Response:
        asked.append(request)
        image = {"type": "image", "mime_type": "image/png", "data": base64.b64encode(b"a picture").decode()}
        return httpx2.Response(200, json=an_answer({"type": "text", "text": "Here you are"}, image))

    assert await ask(gemini(answer)) == b"a picture"
    (request,) = asked
    assert request.url == "https://generativelanguage.googleapis.com/v1beta/interactions"
    assert request.headers["x-goog-api-key"] == KEY.get_secret_value()
    body = json.loads(request.content)
    assert body["model"] == "gemini-nano-banana-3"
    assert body["store"] is False  # otherwise Google keeps the photo for 55 days
    base, mask, words = body["input"]
    assert base64.b64decode(base["data"]) == b"photo" and base64.b64decode(mask["data"]) == b"mask"
    assert [i["annotations"][0]["reference_type"] for i in (base, mask)] == ["base_image", "mask"]
    assert words == {"type": "text", "text": "Only the teeth."}
    assert KEY.get_secret_value() not in str(request.url) + request.content.decode()


@pytest.mark.parametrize(
    ("status", "code", "ours"),
    [
        (400, "invalid_request", "ai_unable"),
        (400, "failed_precondition", "ai_credit"),  # billing is switched off
        (400, "image_safety", "nothing_painted"),
        (401, "authentication", "ai_key"),
        (402, "payment_required", "ai_credit"),
        (403, "permission_denied", "ai_key"),
        (429, "quota_exceeded", "ai_limit"),
        (503, "service_unavailable", "ai_busy"),
    ],
)
async def test_what_goes_wrong_at_google_is_said_in_our_words(status, code, ours, capsys):
    refusal = {"error": {"code": code, "message": f"Something about {KEY.get_secret_value()}"}}
    with pytest.raises(AppError) as caught:
        await ask(gemini(lambda _: httpx2.Response(status, json=refusal)))
    assert caught.value.code == ours and 400 <= caught.value.status_code != 401  # that one would mean our own session
    assert "Something about" not in caught.value.public_message
    seen = f"{caught.value!r} {caught.value.__cause__!r} {capsys.readouterr().out}"
    assert KEY.get_secret_value() not in seen


@pytest.mark.parametrize("name", fails_with(""))
async def test_whatever_they_say_the_key_and_the_photo_are_neither_logged_nor_repeated(name):
    key, photo = KEY.get_secret_value(), base64.b64encode(b"a photo of a mouth" * 40).decode()
    for secret in (key, key[:12] + "…", photo):
        reply, fault = fails_with(secret)[name]
        hosts = FakeHosts({"generativelanguage.googleapis.com": reply})
        with all_logs() as logs, pytest.raises(AppError) as caught:
            await ask(GeminiPainter(hosts.http()))
        assert caught.value.code in (f"ai_{fault}", "nothing_painted") and len(hosts.sent) == 1
        assert logs and secret not in f"{logs} {caught.value!r} {caught.value.public_message}"


@pytest.mark.parametrize("answer", [an_answer(), an_answer({"type": "text", "text": "I'd rather not"}), {}, []])
async def test_an_answer_without_a_picture(answer):
    with pytest.raises(NothingPainted):
        await ask(gemini(lambda _: httpx2.Response(200, json=answer)))


async def test_no_answer_and_nobody_pays_for_a_second_try():
    asked: list[httpx2.Request] = []

    def silence(request: httpx2.Request) -> httpx2.Response:
        asked.append(request)
        raise httpx2.ReadTimeout("too slow", request=request)

    with pytest.raises(YourAIFailed, match="slow"):
        await ask(gemini(silence))
    assert len(asked) == 1


def test_every_refusal_has_words_for_a_person():
    assert all(
        issubclass(e, AppError) and e.public_message != AppError.public_message for e in (OtherPicture, NothingPainted)
    )
