# 10. A model paints a look only when you press for it

**Status:** accepted, as the one exception to [ADR 6](0006-a-try-on-changes-your-own-teeth.md)

## Context
The try-on on the phone moves and recolours a person's own teeth. That's honest and free, but it looks drawn, and it can't show
what isn't in the photo: a closed gap, or veneers. Picture models have got good at repainting only what a mask allows.

## Decision
A section of its own under the looks: "Painted by AI", by Google's Gemini (`gemini-nano-banana-3`).
- **Off until you press.** The button says what it costs, and the text next to it that the photo then goes to Google. A photo
  stays on the phone otherwise, and no other part of a try-on sends one.
- **Your own key.** It travels with that one request and isn't stored or logged.
- **As little as possible.** Only the part around the mouth leaves the phone, with the outlines of the teeth (ADR 8).
- **Our words.** One text for each of five looks (`painting/looks.py`). Nobody can add to them.
- **Our code has the last word** (`painting/canvas.py`). It decides which teeth a treatment is for. If anything else changed in
  the picture that comes back, or if teeth moved that shouldn't, nobody gets to see it. The colour goes back to what the
  treatment can do. Only the painted teeth are returned, and the phone lays them over its own photo, so a face can't change.
- **One press, one payment.** Nothing asks twice by itself. The browser keeps every picture with its photo and look.
- **Not after an escalated scan,** and always with "an example, not a prediction".

## What was considered
- **Models that run here.** Those that follow words need a bigger graphics card than most computers have. The ones that fit a
  phone only fill holes.
- **OpenAI's GPT Image.** Ranks a little higher, takes a mask too, and seems to cost up to four times as much.
- **Letting it paint the whole face.** Looks best, and nobody could say what changed.

## Consequences
- A picture costs its owner about 4.5 US cents (about ₹4), also when we refuse to show it.
- We ask Google not to store it (`store: false`). It may still log what it gets for a limited time, to look for misuse, and the
  page says so. Google's terms allow this for adults only.
- Three real pictures of people we made up went into this: a cleaning, veneers and a closed gap. All three passed the checks.
  Straight and whiter have only been tested with a stand-in, and no real person's mouth has been painted.
- The model is a preview of what's possible, not of one's own teeth: it guesses the parts that the photo doesn't show.
