# 6. A try-on changes your own teeth, and nothing is generated

**Status:** accepted. A painted look is the one exception, for whoever presses for it ([ADR 10](0010-a-model-paints-only-when-you-press.md))

## Context
People should see a treatment on their own photo, whatever their camera and light are like. There are two ways to make that
picture: a generative model (a GAN or a diffusion model) that paints a new mouth, or code that finds the teeth in the photo
and changes those.

## Decision
The second. On the person's own device:
1. MediaPipe finds the face and the lips. A dark photo is lit again first, as if the camera had measured the face.
2. `teeth.ts` finds the biting edge and the lines between the upper teeth.
3. `straight.ts` moves each tooth as one stiff piece into a line that suits this mouth. `recolour.ts` takes off stains, or
   whitens by as much as trials measured.
4. Only pixels between the lips can change.

## Why not a generative model
- **It makes teeth up.** Then nobody can say what a treatment changed and what the model did, and "braces don't whiten"
  can't be a rule that a test checks. Ours is (`simulate.test.ts`).
- **It needs the photo,** on a server with a graphics card, or gigabytes on the phone. Ours needs 7 MB once and about two
  seconds, and the photo stays where it is. That's also why it works online, where we have no server.
- **It looks too good.** A chip, a stain or a crooked lower tooth that quietly disappears is a promise that nobody made.

## What it can't do
Fill a gap where a tooth is missing, mend a chip, or show what the lips hide. The lower teeth stay as they are for now. Where
it can't tell one tooth from the next, it says so and moves nothing. It has only been measured on people we made up.

## When to look at this again
When a look needs something that isn't in the photo, such as a missing tooth or veneers. Our own 3D teeth come first then,
and a model that runs on the device second.
