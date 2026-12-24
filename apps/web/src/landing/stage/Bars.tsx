import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { MONTHS } from "@/jaw/three/chart";
import { Columns } from "@/jaw/three/Columns";
import { live } from "../store";
import { jaw, looks } from "./shared";

/** Twelve columns, one a month, that the teeth land on in the clinic's view. */
export function Bars() {
  const columns = useMemo(() => new Columns(MONTHS), []);
  useEffect(() => () => columns.dispose(), [columns]);
  useFrame(() => {
    const model = jaw.model;
    if (!model) return;
    if (columns.group.parent !== model.upper) model.upper.add(columns.group);
    columns.update(looks.clinic, live.bars);
  });
  return null;
}
