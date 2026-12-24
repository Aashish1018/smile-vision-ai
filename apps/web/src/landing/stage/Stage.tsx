import { Suspense, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { NeutralToneMapping } from "three";
import { asked3D } from "@/jaw/support";
import { Backdrop } from "./Backdrop";
import { Bars } from "./Bars";
import { Holograms } from "./Holograms";
import { JawActor } from "./JawActor";
import { Mirror } from "./Mirror";
import { PaceKeeper } from "@/jaw/three/PaceKeeper";
import { Studio } from "@/jaw/three/Studio";

/** One canvas behind the whole page. */
export default function Stage({ onTooSlow }: { onTooSlow: () => void }) {
  const sharpest = Math.min(window.devicePixelRatio || 1, 1.75);
  const [dpr, setDpr] = useState(sharpest);
  return (
    <Canvas
      className="l-canvas"
      aria-hidden="true"
      camera={{ fov: 28, position: [0, 0, 20], near: 0.05, far: 80 }}
      dpr={dpr}
      gl={{ antialias: true, stencil: true, powerPreference: "high-performance", toneMapping: NeutralToneMapping }}
      onCreated={({ gl }) => {
        // What shows through the gums is blurred anyway, so half resolution looks the same for a third less work.
        gl.transmissionResolutionScale = 0.5;
      }}
      style={{ position: "fixed", inset: 0, pointerEvents: "none" }}
    >
      <Backdrop />
      <Studio />
      <hemisphereLight args={["#ffffff", "#ffe9e2", 1.35]} />
      <directionalLight position={[-4, 9, 9]} intensity={1.15} color="#fffaf4" />
      <Suspense fallback={null}>
        <JawActor />
        <Mirror />
        <Bars />
      </Suspense>
      <Holograms />
      {asked3D() !== "on" && <PaceKeeper sharpest={sharpest} onChange={setDpr} giveUp={onTooSlow} />}
    </Canvas>
  );
}
