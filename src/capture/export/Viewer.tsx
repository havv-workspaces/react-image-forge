import { OrbitControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState, type MutableRefObject } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { ExportFrame } from "./exportZip";
import { resolveLook, specFromPosition, viewerDpr, type Look } from "./look";
import { cameraPose, DEFAULT_FOV_DEG, type Bounds, type PresetId } from "./presets";
import { renderFrames } from "./renderFrames";

/** What the page can ask of the viewer. */
export interface ViewerApi {
  /** One frame per camera of the preset (or, for `view`, the angle the user is looking from). */
  render(preset: PresetId, opts: { view?: boolean; signal?: AbortSignal; onProgress?: (done: number, total: number) => void }): Promise<ExportFrame[]>;
}
export interface ViewerProps {
  glb: Uint8Array;
  look: Look;
  preset: PresetId;
  /** A heavy GPU job is running: draw at 1x so the viewer stays out of its way. */
  busy?: boolean;
  apiRef: MutableRefObject<ViewerApi | null>;
  onError?: (code: "parse_failed" | "context_lost") => void;
  /** True once the model is loaded and `apiRef` can render; false again when it goes away. */
  onReady?: (ready: boolean) => void;
}

/** Parses the glb; the mesh stays upright (y up, base at y = 0) as the builder made it. */
function useModel(glb: Uint8Array, onError?: ViewerProps["onError"]): { model: THREE.Group; bounds: Bounds } | null {
  const [state, setState] = useState<{ model: THREE.Group; bounds: Bounds } | null>(null);
  useEffect(() => {
    let alive = true;
    let group: THREE.Group | null = null;
    const bytes = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer;
    new GLTFLoader().parseAsync(bytes, "").then(
      (gltf) => {
        group = gltf.scene;
        group.traverse((o) => {
          if (o instanceof THREE.Mesh) o.castShadow = true;
        });
        const box = new THREE.Box3().setFromObject(group);
        const bounds: Bounds = { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] };
        if (alive) setState({ model: group, bounds });
      },
      () => alive && onError?.("parse_failed"),
    );
    return () => {
      alive = false;
      group?.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
        }
      });
      setState(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glb]);
  return state;
}

/** Procedural studio reflections: no HDR file to download. */
function StudioEnvironment({ intensity }: { intensity: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const rt = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = rt.texture;
    scene.environmentIntensity = intensity;
    return () => {
      scene.environment = null;
      rt.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, intensity]);
  return null;
}

function Lights({ lighting }: { lighting: Look["lighting"] }) {
  if (lighting === "studio-hard")
    return (
      <>
        <StudioEnvironment intensity={0.15} />
        <directionalLight position={[2.5, 4, 3]} intensity={3.2} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-1.5} shadow-camera-right={1.5} shadow-camera-top={1.5} shadow-camera-bottom={-1.5} shadow-bias={-0.0005} />
        <directionalLight position={[-3, 1.5, -2]} intensity={0.35} />
      </>
    );
  if (lighting === "outdoor")
    return (
      <>
        <StudioEnvironment intensity={0.35} />
        <hemisphereLight args={["#bcd7ff", "#8a7b66", 1.1]} />
        <directionalLight position={[3, 5, 2]} color="#fff3dc" intensity={2.4} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-1.5} shadow-camera-right={1.5} shadow-camera-top={1.5} shadow-camera-bottom={-1.5} shadow-bias={-0.0005} />
      </>
    );
  return (
    <>
      <StudioEnvironment intensity={1} />
      <directionalLight position={[1.5, 4, 2.5]} intensity={1.1} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-1.5} shadow-camera-right={1.5} shadow-camera-top={1.5} shadow-camera-bottom={-1.5} shadow-bias={-0.0005} shadow-radius={6} />
    </>
  );
}

/** The one scene both the screen and the export draw. */
function ProductScene({ glb, look, preset, apiRef, onError, onReady }: Omit<ViewerProps, "busy">) {
  const loaded = useModel(glb, onError);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null;
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const resolved = useMemo(() => resolveLook(look, preset), [look, preset]);

  // frame the object once it is there
  useEffect(() => {
    if (!loaded) return;
    const pose = cameraPose({ azimuthDeg: 25, elevationDeg: 15 }, loaded.bounds);
    camera.position.set(...pose.position);
    controls?.target.set(...pose.target);
    controls?.update();
    invalidate();
  }, [loaded, camera, controls, invalidate]);

  useEffect(() => {
    if (!loaded) return;
    apiRef.current = {
      render: (p, opts) => {
        const bounds = loaded.bounds;
        const cameras = opts.view && controls ? [{ ...specFromPosition(camera.position.toArray() as [number, number, number], controls.target.toArray() as [number, number, number]), fovDeg: DEFAULT_FOV_DEG }] : undefined;
        return renderFrames({ gl, scene, bounds, preset: p, look, cameras, signal: opts.signal, onProgress: opts.onProgress }).finally(invalidate);
      },
    };
    onReady?.(true);
    return () => {
      apiRef.current = null;
      onReady?.(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, gl, scene, look, camera, controls, invalidate, apiRef]);

  useEffect(() => {
    gl.shadowMap.enabled = resolved.groundShadow;
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => (m.needsUpdate = true));
    });
    invalidate();
  }, [gl, scene, resolved, invalidate, loaded]);

  if (!loaded) return null;
  return (
    <>
      <Lights lighting={resolved.lighting} />
      <primitive object={loaded.model} />
      {resolved.groundShadow && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.0005, 0]} receiveShadow>
          <planeGeometry args={[8, 8]} />
          <shadowMaterial opacity={0.28} />
        </mesh>
      )}
    </>
  );
}

export default function Viewer(props: ViewerProps) {
  const resolved = resolveLook(props.look, props.preset);
  const bg = resolved.background;
  return (
    <div className="capture__viewer" data-bg={bg.kind} style={bg.kind === "color" ? { background: bg.hex } : undefined}>
      <Canvas
        flat
        shadows="percentage"
        frameloop="demand"
        dpr={viewerDpr(!!props.busy, window.devicePixelRatio)}
        camera={{ fov: DEFAULT_FOV_DEG, near: 0.01, far: 100, position: [0, 1, 3] }}
        gl={{ alpha: true, antialias: true, preserveDrawingBuffer: false }}
        onCreated={({ gl, invalidate }) => {
          const el = gl.domElement;
          el.addEventListener("webglcontextlost", (e) => {
            e.preventDefault();
            props.onError?.("context_lost");
          });
          el.addEventListener("webglcontextrestored", () => invalidate());
        }}
      >
        <OrbitControls makeDefault enableDamping={false} minPolarAngle={0.05} maxPolarAngle={Math.PI / 2 + 0.2} />
        <ProductScene glb={props.glb} look={props.look} preset={props.preset} apiRef={props.apiRef} onError={props.onError} onReady={props.onReady} />
      </Canvas>
    </div>
  );
}
