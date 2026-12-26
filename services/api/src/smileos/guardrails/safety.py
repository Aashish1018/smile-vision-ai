"""Clinical-safety guardrails.

SmileOS screens and educates; it does not diagnose. These checks run on model output
deterministically, so a prompt regression can't quietly turn the product into a diagnostic device:

* `find_diagnostic_claims` flags definitive disease statements ("you have oral cancer").
* `enforce_screening_language` rewrites them and appends the escalation notice.
* `screening_text` does the same for one field, and keeps it within the field's length limit.
"""

from __future__ import annotations

import re

DISCLAIMER = (
    "This is an AI screening aid, not a diagnosis. Only a licensed dentist can diagnose "
    "conditions after an in-person examination."
)
ESCALATION_NOTICE = (
    "Something in this photo should be looked at by a dentist soon. Please book an in-person "
    "examination; if a sore, patch or lump has lasted more than two weeks, mention that when booking."
)

# In a textbook's words and in everybody's: models are told to write plainly, so "gum disease" comes more often.
_CONDITIONS = (
    r"(?:(?:oral|mouth|tongue|lip) +)?cancer|carcinoma|malignan\w*|tumou?r|leukoplakia|erythroplakia|lichen +planus"
    r"|periodontitis|gingivitis|pulpitis|(?:gum|periodontal) +(?:disease|infection)|abscess(?:es)?|infection"
    r"|(?:tooth +|dental +)?(?:caries|decay)|cavit(?:y|ies)"
)
_HOW = r"(?:(?:clearly|definitely|probably|likely|early|mild|moderate|severe|serious|advanced|active|an?|some) +){0,3}"
#: "Your gums are infected" names a condition, too.
_STATES = {
    "infected": "infection",
    "decayed": "decay",
    "rotten": "decay",
    "abscessed": "abscess",
    "cancerous": "cancer",
    "malignant": "cancer",
}
# Only within a line, so a heading and the text below it aren't read as one sentence.
# Hedged phrasings ("whether this is an infection", "if it's an abscess") are not claims, and neither are questions.
DIAGNOSTIC_CLAIM = re.compile(
    r"\b(?<!whether\s)(?<!if\s)(?<!when\s)(?<!do\s)(?:"
    r"(?:you +(?:(?:clearly|definitely|probably|likely) +)?(?:have|suffer +from|are +suffering +from)|you'?ve(?: +got)?"
    r"|this +is|that +is|(?:it|that)'?s|it +is|diagnosed +with|confirms?"
    r"|(?:(?:the|this|your) +)?(?:photo|picture|image|scan) +(?:clearly +)?shows"
    r"|(?:your|the|this|that) +(?:[\w-]+ +){1,4}(?:has|have))"
    rf" +{_HOW}(?P<cond>{_CONDITIONS})"
    rf"|(?:your|the|this|that) +(?:[\w-]+ +){{1,4}}(?:is|are|looks?) +{_HOW}(?P<state>{'|'.join(_STATES)}))\b",
    re.IGNORECASE,
)


def find_diagnostic_claims(text: str) -> list[str]:
    return [m.group(0) for m in DIAGNOSTIC_CLAIM.finditer(text)]


def enforce_screening_language(text: str) -> tuple[str, bool]:
    """Soften definitive claims into screening language. Returns (text, was_modified)."""
    modified = False

    def _soften(m: re.Match[str]) -> str:
        nonlocal modified
        modified = True
        cond = m.group("cond") or _STATES[m.group("state").lower()]
        return f"{'There' if m.group(0)[0].isupper() else 'there'} may be signs worth checking for {cond}"

    out = DIAGNOSTIC_CLAIM.sub(_soften, text)
    if modified and ESCALATION_NOTICE not in out:
        out = f"{out.rstrip()}\n\n{ESCALATION_NOTICE}"
    return out, modified


def screening_text(text: str, *, limit: int | None = None, notice: bool = False) -> str:
    """Reword one model-written field. Rewording makes text longer, so `limit` trims the wording,
    never the escalation notice, to stay inside the field's schema limit."""
    out, modified = enforce_screening_language(text)
    if not modified:
        return text
    tail = f"\n\n{ESCALATION_NOTICE}" if notice else ""
    body = out.removesuffix(ESCALATION_NOTICE).rstrip()
    if limit is not None and len(body) + len(tail) > limit:
        body = body[: limit - len(tail) - 1].rstrip() + "…"
    return body + tail
