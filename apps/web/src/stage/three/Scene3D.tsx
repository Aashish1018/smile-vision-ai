import { Suspense, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { NeutralToneMapping } from "three";
import { asked3D } from "@/jaw/support";
import { PaceKeeper } from "@/jaw/three/PaceKeeper";
import { Satin } from "@/jaw/three/Satin";
import { satinUniforms } from "@/jaw/three/satinUniforms";
import { Studio } from "@/jaw/three/Studio";
import { Actor } from "./Actor";

/** The live 3D stage. Everything that needs three.js in the app is behind this one lazy import. */
export default function Scene3D({ onTooSlow }: { onTooSlow: () => void }) {
  const sharpest = Math.min(window.devicePixelRatio || 1, 1.75);
  const [dpr, setDpr] = useState(sharpest);
  const satin = useMemo(satinUniforms, []);
  const resting = useRef(false);
  return (
    <Canvas
      className="stage-canvas"
      aria-hidden="true"
      frameloop="demand"
      camera={{ fov: 28, position: [0, 0, 20], near: 0.05, far: 80 }}
      dpr={dpr}
      gl={{ antialias: true, stencil: true, powerPreference: "high-performance", toneMapping: NeutralToneMapping }}
      onCreated={({ gl }) => {
        // What shows through the gums is blurred anyway, so half resolution looks the same for a third less work.
        gl.transmissionResolutionScale = 0.5;
      }}
      style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
    >
      <Satin uniforms={satin} />
      <Studio />
      <hemisphereLight args={["#ffffff", "#ffe9e2", 1.35]} />
      <directionalLight position={[-4, 9, 9]} intensity={1.15} color="#fffaf4" />
      <Suspense fallback={null}>
        <Actor satin={satin} resting={resting} />
      </Suspense>
      {asked3D() !== "on" && (
        <PaceKeeper sharpest={sharpest} onChange={setDpr} giveUp={onTooSlow} resting={() => resting.current} />
      )}
    </Canvas>
  );
}
