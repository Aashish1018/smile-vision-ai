"""Photo screening pipeline: normalize → vision findings → measured teeth → triage → preview.

Scores and the preview are cosmetic, so only a routine photo gets them. If the model doesn't answer, the scan still
ends: with what the phone measured, and with the verdict that nobody has looked yet.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from smileos.core.errors import ModelUnavailable
from smileos.core.logging import log
from smileos.imaging.normalize import normalize_photo
from smileos.imaging.preview import PreviewResult, whiten
from smileos.llm.client import ChatModel
from smileos.llm.faults import YourAIFailed
from smileos.vision.measured import Measured, add_measured
from smileos.vision.prompts import FINDINGS_PROMPT_VERSION, FINDINGS_SYSTEM, FINDINGS_USER
from smileos.vision.schemas import Findings, ImageQuality
from smileos.vision.triage import Triage, TriageLevel, triage

StageCallback = Callable[[str], Awaitable[None]]

# Before anybody has looked: we have a photo, and that's all we know about it.
_NOTHING_YET = Findings(image_quality=ImageQuality.ACCEPTABLE, teeth_visible=True, observations=[], summary="")


@dataclass(frozen=True, slots=True)
class ScreeningResult:
    photo: bytes
    findings: Findings
    triage: Triage
    preview: PreviewResult | None
    looked: bool
    latency_ms: int
    prompt_version: str = FINDINGS_PROMPT_VERSION


async def _noop(_: str) -> None:
    return None


async def _told(llm: ChatModel, photo: bytes, patience_s: float) -> Findings | None:
    try:
        async with asyncio.timeout(patience_s):
            return await llm.structured(
                operation="vision.findings",
                system=FINDINGS_SYSTEM,
                user=FINDINGS_USER,
                schema=Findings,
                images=[photo],
            )
    except YourAIFailed:
        raise  # they can pick another one, and the photo is still in their hands
    except (ModelUnavailable, TimeoutError) as exc:
        log.warning("nobody_looked", error=repr(exc))
        return None


async def screen_photo(
    raw: bytes,
    *,
    llm: ChatModel,
    max_side: int,
    measured: Measured | None = None,
    patience_s: float = 90,
    on_stage: StageCallback = _noop,
) -> ScreeningResult:
    started = time.perf_counter()
    await on_stage("normalizing")
    photo = await asyncio.to_thread(normalize_photo, raw, max_side=max_side)

    await on_stage("screening")
    told = await _told(llm, photo, patience_s)
    findings = add_measured(told.seen().in_screening_language() if told else _NOTHING_YET, measured)

    await on_stage("scoring")
    tri = triage(findings, looked=told is not None)

    preview = None
    if tri.level == TriageLevel.ROUTINE:
        await on_stage("preview")
        preview = await asyncio.to_thread(whiten, photo)

    return ScreeningResult(
        photo=photo,
        findings=findings,
        triage=tri,
        preview=preview,
        looked=told is not None,
        latency_ms=int((time.perf_counter() - started) * 1000),
    )
