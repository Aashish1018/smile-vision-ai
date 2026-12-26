# People who don't exist

We never commit a real person's mouth, so this folder makes people up and photographs them. Every photo comes with what a
real one never has, the right answers: which tooth each pixel shows, where the 68 points of the face are, and how many
millimetres a pixel is.

```bash
# From apps/web. The first line grows teeth and gums, the second takes the photo, about a minute on a graphics card.
node scripts/people/teeth.ts
uv run --no-project --python 3.13 --with bpy==5.3.1 --with pillow --with scipy \
    python scripts/people/photo.py coffee smile
```

`smile` is a close-up and `face` shows everything. `--draft` is small and takes 20 seconds. Everything lands in `.work/`,
which git ignores: `coffee-smile.png`, its answer sheet `coffee-smile-teeth.png` (a pixel's value is the FDI number of its
tooth, and 0 is no tooth) and `coffee-smile.json`.

| Who | What's in their mouth |
|---|---|
| `coffee` | Coffee stains, a chipped upper left front tooth, a little plaque |
| `gap` | A gap between the front teeth, two turned ones beside them, no room at the bottom |
| `urgent` | Two dark spots at the gum on the upper left, sore gums around them, plaque |
| `crowded` | Both upper canines high up, the second teeth behind the front ones, no room at the bottom either |

A person is an entry in `people.json`: the shape of the face, the expression, the skin and the mouth. The teeth and gums
are the site's own (`src/jaw/anatomy.ts`), only finer and with the edges and grooves of real front teeth.

**By the thousand:** [`services/teeth`](../../../../services/teeth/README.md) makes up people by chance and photographs them with this same studio, to
teach a network of our own.

**What they're for:** `services/api/tests/mouths` holds small copies that the whitening is measured on, and
`e2e/fixtures/people` holds the ones that the browser tests try on. `src/tryon/fixtures` goes with them: their mouths, and the
outlines that `src/teeth` gave for these very photos. A photo of a made-up person isn't proof that it works on yours.

**Whose work this stands on**

- The face is [ICT-FaceKit](https://github.com/ICT-VGL/ICT-FaceKit) by the USC Institute for Creative Technologies (MIT
  licence). `face.py` downloads what it needs from one fixed commit.
- [Blender](https://www.blender.org) takes the pictures. It's under the GPL, which covers the program and not the pictures
  made with it. Nothing of it ships with SmileOS.
