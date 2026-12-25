# The network that finds teeth

`see.onnx` and `tell.onnx` are [SlimSAM-77](https://huggingface.co/Zigeng/SlimSAM-uniform-77) (Apache-2.0, see `LICENSE`), a
small version of Segment Anything. We changed nothing about what it learned. `scripts/teeth/export.py` only cuts it to a
wide, low picture, splits it in two (one part looks at the photo once, the other tells what's at a point) and stores its
large tables in one byte a number. Run it again and you get files that do the same, though not byte for byte.

It doesn't know what a tooth is. `../find.ts` asks it about a grid of points and keeps what looks like a tooth.
