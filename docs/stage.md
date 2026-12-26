# The stage

On every screen of the app the same 3D jaw stands beside the page and acts out what the page is about. It unfolds into a map for
your notes, wears the braces you're reading about, and blows bubble gum while a photo is checked. It lives in
`apps/web/src/stage/` and shares the jaw itself (`src/jaw/`) with the [landing page](landing-page.md), but no code of the page.

## How it works

**The page asks, the jaw glides.** A page never moves the jaw. It says which *act* it wants, and `three/Actor.tsx` takes the jaw
there from wherever it is. The stage sits in `AppFrame`, outside the routes, so it survives a change of page.

```
a part of the page comes to the middle of the screen
  → useAct("map", { notes })          useAct.ts
  → useStage: { act: "map", notes }   store.ts
  → POSES.map                         three/poses.ts
  → one step closer, every frame      three/Actor.tsx
```

| File | Its job |
|---|---|
| `store.ts` | What the jaw should do (`useStage`), what changes every frame (`live`), and how the page reaches the scene (`scene`) |
| `useAct.ts` | Asks for an act while a part of the page is in the middle of the screen |
| `Stage.tsx` | The frame, the pointer, captions, and the drawing for computers without a graphics card |
| `OnStage.tsx` | Puts something of the page's own where the jaw was, such as your photo in the try-on |
| `Pins.tsx`, `pins.ts` | Numbers on the map and names on the chart. HTML that the scene moves along |
| `fixes.ts` | What each treatment shows, step by step, and on which teeth |
| `brushing.ts` | Where the brush is at any moment of the two minutes |
| `three/` | Everything that needs three.js, behind one lazy import (`Scene3D.tsx`) |

## The acts

| Act | What the jaw does | Where |
|---|---|---|
| `hello` | Faces you and follows the pointer | Wherever there's nothing else to show |
| `pose` | Shows how to stand for the photo | New scan, a shared link |
| `smile` | Shut, with its teeth showing. Whitens with the before and after slider | A photo, or good news |
| `blow` | Blows a bubble while a photo is checked | New scan |
| `map` | Both arches fold out flat, with the notes on them | A scan, my scans, the dentist's desk |
| `chart` | The front teeth grow into columns | Scores and numbers |
| `think`, `talk` | Chews on something, or answers | While a plan is drafted, and questions |
| `fix` | Acts out a treatment | Treatments |
| `brush` | Gets its teeth brushed | Treatments, at the end |
| `print` | A photo slides out between its teeth | A shared link |
| `lost` | A front tooth has fallen out | A page, scan or link that isn't there |
| `mirror` | Out of sight, because your own smile is there | Try-on |

## Rules

- **The page has to work without it.** The canvas, captions and pins are hidden from screen readers, so whatever the jaw shows is
  also in the page's words, and every pin is also in the list of notes. Without a graphics card there's `MouthMap`, a drawing.
- **Nothing outside `three/` imports three.js.** Otherwise the whole 3D engine is in the first download of every page.
- **What changes every frame goes into `live`, not into the store.** React would draw the page again 60 times a second.
- **It only draws when something changes.** After writing to `live`, call `scene.redraw()`. Without it nothing moves until the next
  breath. At rest the jaw takes a frame at most every 50 ms, and none with "reduce motion" set or in a hidden tab.
- **Keep the subject of `useAct` the same object between renders** (`useMemo`), or it starts over each time.
- **What you press or point at comes first.** `actOf` returns `map` while a note is picked, whatever the page asks for. Scrolling on
  lets go of the note.
- **`serious` turns the lights down.** Set it when somebody needs a dentist, and take it back when the page goes.
- **Every fact in `fixes.ts` comes from an article** in `services/api/knowledge/articles`. The captions are read as advice.

## Adding things

**An act:** add its name to `Act` in `store.ts` and its pose to `POSES`. TypeScript asks for the second once you've done the first.
If it needs props, give it a class with an `update` that returns whether it's still moving, like `three/LostTooth.ts`.

**A treatment:** add it to `SHOWS` in `fixes.ts` with its steps and times, then teach `three/Fixes.ts` to play it. One that isn't in
`SHOWS` is listed on the page, and the jaw says hello instead.

## When a computer is slow

The scene measures itself once a second (`jaw/three/pace.ts`). Under 42 frames a second it draws fewer pixels, and if that doesn't
help it goes back to sharp. Below 14 for five seconds, the drawing takes over. `?3d=on` and `?3d=off` in the address force
either one. While `pnpm dev` runs, `window.stage`, `window.jaw` and `window.setStage` are there to try things out in the console.
