import { useMemo } from "react";
import { useLoader } from "@react-three/fiber";
import { FileLoader } from "three";
import upperUrl from "@/jaw/assets/gum-upper.bin?url";
import lowerUrl from "@/jaw/assets/gum-lower.bin?url";
import { parseGum } from "./geometry";
import { JawModel } from "./JawModel";

/** Downloads the gums and grows the teeth: a regular set, or the landing page's example mouth. */
export function useJaw(example = false): JawModel {
  const [upper, lower] = useLoader(FileLoader, [upperUrl, lowerUrl], (l) => l.setResponseType("arraybuffer")) as ArrayBuffer[];
  return useMemo(() => new JawModel({ upper: parseGum(upper), lower: parseGum(lower) }, example), [upper, lower, example]);
}
