"""What a painter is asked for: one look for every kind of treatment, in our own words. Nobody can add to them."""

from __future__ import annotations

from enum import StrEnum

PAINT_PROMPT_VERSION = "paint-v1"


class Look(StrEnum):
    CLEANED = "cleaned"
    STRAIGHT = "straight"
    CLOSED = "closed"
    VENEERS = "veneers"
    WHITER = "whiter"


_ALWAYS = """\
This is a photo of a person's mouth. Repaint only the masked area, so that it looks like a photograph of the same \
mouth, taken at the same moment with the same camera: same angle, same light and shadows, same focus and grain. The \
lips, the skin and the tongue stay exactly as they are. Teeth have natural human shapes, and there are as many as \
before."""

WORDS: dict[Look, str] = {
    Look.CLEANED: """\
Show these teeth right after a professional cleaning. Tartar, plaque and stains on the surface are gone, also between \
the teeth and along the gums. Every tooth keeps its exact position, angle, size and shape, every chip and every gap, \
and the natural shade that it has underneath. It isn't whiter than that.""",
    Look.STRAIGHT: """\
Show these teeth after braces. They stand side by side in one smooth, even arch: none of them is turned, tilted, \
overlapping, too high, too low or too far back, and there are no gaps between them. The edges of the upper teeth \
follow the curve of the lower lip. Where a tooth was hidden behind another, all of it can be seen now. They are still \
this person's own teeth: each keeps its size, its shape, its surface and its colour, and isn't whiter than before.""",
    Look.CLOSED: """\
Show these teeth after a dentist closed the gaps between the front teeth with tooth-coloured composite. The teeth on \
both sides of a gap are a little wider, in natural proportions, and just touch. Everything else about them stays: \
position, angle, length, surface and colour. They are neither straighter nor whiter than before.""",
    Look.VENEERS: """\
Show the upper front teeth with thin porcelain veneers. They are even and in natural proportions: the two in the \
middle are the largest, those beside them slightly narrower and shorter, then the canines. Their shade is light and \
natural, not pure white, with slightly translucent edges and a fine surface texture. The lower teeth stay exactly as \
they are.""",
    Look.WHITER: """\
Show these teeth after a dentist whitened them: about two shades lighter and less yellow, still natural and not pure \
white, and a little darker near the gums and between the teeth. Every tooth keeps its exact position, angle, size and \
shape, every chip and every gap.""",
}


def words_for(look: Look) -> str:
    return f"{_ALWAYS}\n\n{WORDS[look]}"
