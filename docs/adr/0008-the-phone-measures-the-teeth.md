# 8. The phone measures how straight the teeth are

**Status:** accepted

## Context
The vision model can't tell crooked teeth from straight ones. Small local models called a crowded mouth "well-aligned", and
found crowding in straight ones. People see this first about their own teeth, so an app that misses it isn't believed about
anything else.

## Decision
- The person's own device finds the outline of every tooth with a small network ([SlimSAM](../../apps/web/src/teeth/finder/README.md),
  10 MB, in the browser), lays a regular 3D jaw over them and measures the difference in millimetres.
- It sends numbers only. `vision/measured.py` checks them, decides how serious they are and finds the words. The limits come
  from orthodontics: single steps from the Index of Orthodontic Treatment Need, the sum over the front teeth from Little's
  irregularity index.
- Measured notes replace the model's guesses about the same teeth. A scan escalates or doesn't as if they weren't there.

## What was considered
- **A bigger vision model.** Better at describing, but it still doesn't measure, and it isn't on everybody's computer.
- **A network trained on teeth.** The one that fits, SegmentAnyTooth, may not be passed on. Training our own is still open.

## Consequences
- We set the limits on 87 clinic photos that we had sorted by eye into 16 clearly crooked, 26 a bit crooked and 45 straight
  mouths. It flags 13, 5 and 5 of them. Those photos aren't in this repository, and nothing was trained on them.
- The network also draws two teeth as one now and then. An outline that's wider than high is asked about once more, on its left
  and on its right. An upper and a lower one that meet edge to edge still come out as one, and then it can't measure that row.
- It needs a photo from the front with most of the front teeth showing. Otherwise the result says that it couldn't measure.
- A turned tooth that stands level still gets past it. A model that's sure it sees one is still heard.
- The page has to shut itself off from other sites (COOP and COEP headers) to use more than one core.
