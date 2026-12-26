# Our own tooth finder

The try-on and the measuring need the outline of every tooth. Today SlimSAM does that: 10.4 MB, it doesn't know what a tooth is,
and about 250 lines of colour rules around it make up for that. This folder makes a small network that knows only teeth.

**It isn't in the app yet.** It gets there if it wins, see below.

| Step | Where | Command |
|---|---|---|
| 1. Make up people and photograph them | Kaggle, two graphics cards | [Tooth finder](../../.github/workflows/teeth.yml) › `pictures` |
| 2. Train | Kaggle | the same workflow › `train` |
| 3. Publish the run in MLflow and the network on Hugging Face | GitHub | the same workflow › `publish` |

Kaggle's name and token come in through `python3 deploy/setup.py`. No key of ours ever goes to Kaggle.

## Where the labels come from

![Sixteen people who don't exist, half of them with the answers painted on](people.webp)

Nobody drew them. `apps/web/scripts/people` builds a face, puts the site's own 3D teeth into its mouth and takes a photo, so it
knows which tooth every pixel shows. `people.py` makes up the people: skin from pale to very dark, straight, crowded and gappy
teeth, missing ones, coffee, holes, sore gums, beards, open mouths, and light from a candle to a flash. A number always gives
the same person.

Each time a picture is used for training it's turned, cropped, coloured, blurred, and squeezed like a photo from a chat (`views.py`).

## How it finds a tooth

One look gives six numbers for every 2 x 2 pixels: nothing, upper or lower tooth, how likely this is the middle of one, and how far
away that middle is. Bits that point to the same middle are one tooth (`find.py`). So teeth that touch stay two, which is what a
simple "tooth or not" gets wrong.

## The exam

`node scripts/teeth/exam.ts` in `apps/web` asks the app's own `findTeeth` about them, in a browser. It runs in CI whenever something
about finding teeth changes.

| Six photos of `coffee`, `gap` and `urgent` | F1 | Of the teeth that it finds, right | Of all teeth, found | A photo takes |
|---|---|---|---|---|
| SlimSAM, in the app today | 0.774 | 0.989 | 0.636 | 5.9 s |
| Ours | not trained yet | | | |

Measured on GitHub's machines, which have no graphics card. What SlimSAM misses is mostly small teeth further back.

`coffee`, `gap`, `urgent` and `crowded` from `people.json` are never made here, never trained on and never used to choose between
runs. To replace SlimSAM, the network has to

- find at least as many teeth correctly, on them and on real photos,
- be under 4 MB, and at least three times as fast in the browser.

If it doesn't, SlimSAM stays and the comparison is published.

## On your own computer

```bash
uv run --group dev pytest             # without a network
uv run --group train pytest           # with a tiny training, needs about 1 GB of memory
```
