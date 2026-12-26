import { useEffect, useRef, useState } from "react";
import { EXAMPLE, type Measured } from "@/lib/api";
import { upright } from "@/lib/photo";

/** It brings a network of about 10 MB along, so it only loads where a photo is chosen. */
const finder = () => import("@/teeth");
/** Nobody has to wait for a slow phone: after this long, a photo goes without its measurements. */
const PATIENCE = 20_000;
const inTime = <T,>(work: Promise<T> | null) => Promise.race([work, new Promise<null>((done) => setTimeout(done, PATIENCE, null))]);

const examined = async (photo: Blob) => (await finder()).examine(await upright(photo));
/** Finds and measures the teeth in a photo, on this device. Null if this device can't, or takes too long. */
export const measure = (photo: Blob) => inTime(examined(photo).catch(() => null));

/** The teeth in the photo that's chosen right now. `found` is nothing while it looks, and null if it couldn't. */
export function useTeeth(photo: Blob | undefined) {
  const [found, setFound] = useState<Measured | null>();
  const looking = useRef<Promise<Measured | null>>(null);

  useEffect(() => {
    finder().then((f) => f.getReady()).catch(() => {}); // it says so when a photo needs it
  }, []);
  useEffect(() => {
    setFound(undefined);
    looking.current = null;
    if (EXAMPLE) return setFound(null); // nobody to send it to, and the try-on looks for itself
    if (!photo) return;
    let current = true;
    looking.current = examined(photo).catch(() => null);
    void looking.current.then((measured) => current && setFound(measured));
    return () => {
      current = false;
    };
  }, [photo]);

  /** What it found, as soon as it has. */
  return { found, wait: () => inTime(looking.current) };
}

/** What to tell somebody about the teeth in their photo. */
export function aboutTeeth(found: Measured | null | undefined): string | null {
  if (found === undefined) return "Finding your teeth";
  if (!found) return null;
  const { teeth, rows } = found;
  if (!teeth.length) return "No teeth found, so come closer and smile wide";
  const count = teeth.length === 1 ? "One tooth found" : `${teeth.length} teeth found`;
  return rows.length ? `${count} and measured` : `${count}, but straight on we could measure them too`;
}
