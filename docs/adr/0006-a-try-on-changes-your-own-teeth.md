# 6. A try-on changes your own teeth, and nothing is generated

**Status:** accepted. A painted look is the one exception, for whoever presses for it ([ADR 10](0010-a-model-paints-only-when-you-press.md)).
The way teeth are found and moved was replaced in December 2026: the first one only moved upper teeth that were nearly straight.

## Context
People should see a treatment on their own photo, whatever their camera and light are like. There are two ways to make that
picture: a generative model (a GAN or a diffusion model) that paints a new mouth, or code that finds the teeth in the photo
and changes those.

## Decision
The second. On the person's own device, in `apps/web/src/tryon`:
1. The network that measures teeth for a scan ([ADR 8](0008-the-phone-measures-the-teeth.md)) outlines every one of them. That
   doesn't take a face: a picture of only a mouth will do. A dark photo is lit again, as if the camera had measured the teeth.
2. `plan.ts` compares the six front teeth of each row with a regular jaw and with 87 ordinary mouths, and says where each one
   goes. What's off by no more than in a mouth that looks straight stays as it is, down to the last pixel.
3. `paint.ts` draws every tooth in its new place, from its own pixels. It looks from the middle of the tooth outwards, so nothing
   of a neighbour comes along, and what comes out from behind one is stretched from the part that shows. Behind the teeth there's
   gum on one side of the line where they touch, and the dark of the mouth on the other, filled in from the photo's own.
4. `recolour.ts` takes off stains, or whitens by as much as trials measured.
5. Only the teeth and what's between them can change. Lips and skin can't.

## Why not a generative model
- **It makes teeth up.** Then nobody can say what a treatment changed and what the model did, and "braces don't whiten"
  can't be a rule that a test checks. Ours is (`simulate.test.ts`).
- **It needs the photo,** on a server with a graphics card, or gigabytes on the phone. Ours needs 21 MB once and a few
  seconds, and the photo stays where it is. That's also why it works online, where we have no server.
- **It looks too good.** A chip or a stain that quietly disappears is a promise that nobody made.

## What it can't do
Fill a gap where a tooth is missing, or mend a chip. Where a neighbour or the gum hides a part of a tooth, it draws the outline of
a natural one there, and that's a guess. Teeth behind the canines stay. So does a front tooth that the network didn't find, and the
page names it. If the head is turned too far to say where teeth would go, it says so and moves none. We've only looked at changed
pictures of people we made up, never of real ones.

## When to look at this again
When a look needs something that isn't in the photo, such as a missing tooth or veneers. Our own 3D teeth come first then,
and a model that runs on the device second.
