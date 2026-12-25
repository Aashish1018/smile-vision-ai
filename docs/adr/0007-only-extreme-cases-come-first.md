# 7. Only extreme cases come before everything else

**Status:** accepted. Replaces the threshold in [ADR 4](0004-screening-not-diagnosis.md); the rest of it stands.

## Context
"See a dentist first" takes the scores, the treatments, the prices and the try-on off the screen. It came up as soon as a
model thought that it saw a sore with a confidence of 0.3, because a false alarm costs a visit and a miss can cost more.

In practice it came up nearly every time. Asked about healthy smiles, a small local model reported a sore on a lip
("mild", 0.7), another one at the place "None observed on lips" ("moderate", 0.9) and a decayed tooth. An alarm that always
rings warns nobody, and there was nothing left to use the app for.

## Decision
- A scan escalates when a sore or decay is **marked**, which the prompt defines as something nobody
  could miss, and the model is at least 0.7 sure. `vision/triage.py` decides that, and no prompt can lower it.
- Whatever is milder stays on the list of notes, says who should look at it, and hides nothing.
- Badly swollen gums are said at the top, "before anything cosmetic", and hide nothing either. Red gums are common and no
  emergency, and even a good model gets them wrong: Gemini called the pink gums of a made-up person marked, and was 0.9 sure.
- What a model is less than 0.5 sure of isn't shown at all.
- The prompt says what isn't a finding: shine, shadow, the wet inside of a lip, dark or freckled gums.

## Consequences
- A real sore that a model calls mild no longer stops anybody. It's still on the list, and the result still says that a photo
  can't rule anything out.
- The safety suite gates CI at 100% recall for the extreme cases, and now also pins the false alarms that led to this.
