import type { PaintedLook } from "@/lib/api";
import { samePhoto } from "./cut";

/** A picture that somebody paid for. It stays in this browser with its photo, so that nobody pays for it twice. */
export interface Painting {
  /** When it was painted. No two have the same. */
  at: number;
  look: PaintedLook;
  /** What tells its photo from others (cut.ts). */
  print: Uint8ClampedArray;
  /** The part of the photo that was sent, and the painted teeth that go over it. */
  before: Blob;
  teeth: Blob;
}

const NAME = "paintings";

const open = () =>
  new Promise<IDBDatabase>((done, failed) => {
    const asked = indexedDB.open("smileos", 1);
    asked.onupgradeneeded = () => asked.result.createObjectStore(NAME, { keyPath: "at" });
    asked.onsuccess = () => done(asked.result);
    asked.onerror = () => failed(asked.error);
  });

async function ask<T>(mode: IDBTransactionMode, what: (paintings: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await open();
  try {
    return await new Promise((done, failed) => {
      const work = database.transaction(NAME, mode);
      const asked = what(work.objectStore(NAME));
      work.oncomplete = () => done(asked.result);
      work.onabort = () => failed(work.error);
    });
  } finally {
    database.close();
  }
}

export const keep = (painting: Painting) => ask("readwrite", (paintings) => paintings.put(painting));
export const forget = ({ at }: Painting) => ask("readwrite", (paintings) => paintings.delete(at));

/** All that was painted on this photo, whenever that was. */
export const paintingsOf = async (print: Uint8ClampedArray) =>
  (await ask<Painting[]>("readonly", (paintings) => paintings.getAll())).filter((one) => samePhoto(one.print, print));
