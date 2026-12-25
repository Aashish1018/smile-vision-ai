import { SRGBColorSpace, Texture, TextureLoader, Vector2 } from "three";

/** A photo for shaders: `uPhoto` is the picture and `uFit` the part of it that fills a square. */
export class Photo {
  readonly uPhoto = { value: new Texture() };
  readonly uFit = { value: new Vector2(1, 1) };
  ready = false;
  private from: string | null = null;

  constructor(private readonly loaded = () => {}) {}

  /** Loads what's at this address, unless it's already here. */
  show(from: string | null) {
    if (from === this.from) return;
    this.from = from;
    this.ready = false;
    if (!from) return;
    new TextureLoader().load(from, (texture) => {
      if (from !== this.from) return texture.dispose();
      const { width, height } = texture.image as HTMLImageElement;
      texture.colorSpace = SRGBColorSpace;
      this.uPhoto.value.dispose();
      this.uPhoto.value = texture;
      this.uFit.value.set(Math.min(1, height / width), Math.min(1, width / height));
      this.ready = true;
      this.loaded();
    });
  }

  dispose() {
    this.from = null;
    this.ready = false;
    this.uPhoto.value.dispose();
  }
}
