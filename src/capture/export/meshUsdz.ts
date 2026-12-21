import { computeNormals } from "../mesh";
import { assertFinite, glbToPlyMesh, type MeshLimits, type PlyMesh } from "./meshPly";

/** The usda text format holds every number as text: past this a model is too big to make (and to open on a phone). */
const MAX_VERTICES = 600_000;
const MAX_TRIANGLES = 1_200_000;

const num = (x: number): string => (Number.isFinite(x) ? String(Number(x.toPrecision(7))) : "0");
const triple = (a: ArrayLike<number>, i: number): string => `(${num(a[i]!)}, ${num(a[i + 1]!)}, ${num(a[i + 2]!)})`;
const list = (n: number, at: (i: number) => string): string => {
  const parts = new Array<string>(n);
  for (let i = 0; i < n; i++) parts[i] = at(i);
  return parts.join(", ");
};

/**
 * The model as a USD text file. glTF's vertex colours are linear and so is USD's `displayColor`; three's USDZExporter keeps
 * them in `displayColor` but paints the surface one fixed colour, so Quick Look would show a plain model. Here the surface
 * colour is read from `displayColor` (UsdPrimvarReader_float3), which is how a model without textures keeps its colours.
 */
function usda(mesh: PlyMesh, vertexCount: number): string {
  const faceCount = mesh.indices.length / 3;
  const normals = computeNormals({ positions: mesh.positions, indices: mesh.indices });
  const colors = mesh.colors && mesh.colors.length >= vertexCount * 3 ? mesh.colors : undefined;
  const diffuse = colors ? "color3f inputs:diffuseColor.connect = </Model/Material/ColorReader.outputs:result>" : "color3f inputs:diffuseColor = (0.8, 0.8, 0.8)";
  return `#usda 1.0
(
    defaultPrim = "Model"
    doc = "Image Forge 3D Capture"
    metersPerUnit = 1
    upAxis = "Y"
)

def Xform "Model" (
    kind = "component"
)
{
    def Mesh "Mesh" (
        prepend apiSchemas = ["MaterialBindingAPI"]
    )
    {
        int[] faceVertexCounts = [${list(faceCount, () => "3")}]
        int[] faceVertexIndices = [${list(mesh.indices.length, (i) => String(mesh.indices[i]))}]
        point3f[] points = [${list(vertexCount, (i) => triple(mesh.positions, i * 3))}]
        normal3f[] normals = [${list(vertexCount, (i) => triple(normals, i * 3))}] (
            interpolation = "vertex"
        )${
          colors
            ? `
        color3f[] primvars:displayColor = [${list(vertexCount, (i) => triple(colors, i * 3))}] (
            interpolation = "vertex"
        )`
            : ""
        }
        uniform bool doubleSided = true
        uniform token subdivisionScheme = "none"
        rel material:binding = </Model/Material>
    }

    def Material "Material"
    {
        token outputs:surface.connect = </Model/Material/PreviewSurface.outputs:surface>

        def Shader "PreviewSurface"
        {
            uniform token info:id = "UsdPreviewSurface"
            ${diffuse}
            float inputs:metallic = 0
            float inputs:roughness = 0.8
            token outputs:surface
        }${
          colors
            ? `

        def Shader "ColorReader"
        {
            uniform token info:id = "UsdPrimvarReader_float3"
            string inputs:varname = "displayColor"
            float3 outputs:result
        }`
            : ""
        }
    }
}
`;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * A USDZ is a zip with one rule that ordinary zip writers break: the files are stored, not deflated, and each file's data
 * starts on a 64-byte boundary (padding goes in the local header's extra field).
 */
function zipOne(name: string, data: Uint8Array): Uint8Array {
  const nameBytes = new TextEncoder().encode(name);
  let pad = (64 - ((30 + nameBytes.length) % 64)) % 64;
  if (pad > 0 && pad < 4) pad += 64; // an extra field is at least a 4-byte header
  if (data.length > 0xffffffff - 4096) throw new Error("too_large"); // no zip64 here
  const crc = crc32(data);
  const centralAt = 30 + nameBytes.length + pad + data.length;
  const out = new Uint8Array(centralAt + 46 + nameBytes.length + 22);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x04034b50, true);
  dv.setUint16(4, 20, true); // version needed
  dv.setUint16(10, 0, true); // time
  dv.setUint16(12, 0x21, true); // date: 1980-01-01
  dv.setUint32(14, crc, true);
  dv.setUint32(18, data.length, true);
  dv.setUint32(22, data.length, true);
  dv.setUint16(26, nameBytes.length, true);
  dv.setUint16(28, pad, true);
  out.set(nameBytes, 30);
  if (pad > 0) {
    dv.setUint16(30 + nameBytes.length, 0x1986, true); // padding field
    dv.setUint16(32 + nameBytes.length, pad - 4, true);
  }
  out.set(data, 30 + nameBytes.length + pad);
  dv.setUint32(centralAt, 0x02014b50, true);
  dv.setUint16(centralAt + 4, 20, true);
  dv.setUint16(centralAt + 6, 20, true);
  dv.setUint16(centralAt + 14, 0x21, true);
  dv.setUint32(centralAt + 16, crc, true);
  dv.setUint32(centralAt + 20, data.length, true);
  dv.setUint32(centralAt + 24, data.length, true);
  dv.setUint16(centralAt + 28, nameBytes.length, true);
  out.set(nameBytes, centralAt + 46);
  const end = centralAt + 46 + nameBytes.length;
  dv.setUint32(end, 0x06054b50, true);
  dv.setUint16(end + 8, 1, true);
  dv.setUint16(end + 10, 1, true);
  dv.setUint32(end + 12, 46 + nameBytes.length, true);
  dv.setUint32(end + 16, centralAt, true);
  return out;
}

/** A USDZ file (Quick Look, Reality Composer) holding the mesh with its vertex colours. */
export function writeMeshUsdz(mesh: PlyMesh): Uint8Array {
  const vertexCount = Math.floor(mesh.positions.length / 3);
  if (vertexCount === 0 || mesh.indices.length === 0 || mesh.indices.length % 3 !== 0) throw new Error("empty_mesh");
  for (let i = 0; i < mesh.indices.length; i++) if (mesh.indices[i]! >= vertexCount) throw new Error("empty_mesh");
  if (vertexCount > MAX_VERTICES || mesh.indices.length / 3 > MAX_TRIANGLES) throw new Error("too_large");
  assertFinite(mesh);
  return zipOne("model.usda", new TextEncoder().encode(usda(mesh, vertexCount)));
}

/** A glb as a USDZ file (see `writeMeshUsdz`). */
export async function glbToUsdz(glb: Uint8Array, limits: MeshLimits = { maxVertices: MAX_VERTICES, maxTriangles: MAX_TRIANGLES }): Promise<Uint8Array> {
  return writeMeshUsdz(await glbToPlyMesh(glb, limits));
}
