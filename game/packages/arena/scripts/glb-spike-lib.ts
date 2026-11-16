// Spike helpers: export a small fixture scene to GLB and normalise the bytes.
// Shared by scripts/spike-glb-determinism.ts and test/glb-determinism.test.ts.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { Document, WebIO } from "@gltf-transform/core";

export const FIXED_GENERATOR = "showdown-arena-exporter 1";

const here = dirname(fileURLToPath(import.meta.url));
export const PALETTE_PNG_PATH = resolve(
  here,
  "../../../../assets/Kenney/Models/GLB format/Textures/colormap.png",
);

export function loadPaletteBytes(): Uint8Array {
  return new Uint8Array(readFileSync(PALETTE_PNG_PATH));
}

/** GLTFExporter reads blobs through FileReader, which Node lacks. Minimal adapter over Blob.arrayBuffer. */
export function ensureFileReader(): void {
  const g = globalThis as Record<string, unknown>;
  if (typeof g["FileReader"] !== "undefined") return;
  class NodeFileReader {
    result: ArrayBuffer | string | null = null;
    onloadend: (() => void) | null = null;
    onload: (() => void) | null = null;
    readAsArrayBuffer(blob: Blob): void {
      void blob.arrayBuffer().then((buf) => {
        this.result = buf;
        this.onload?.();
        this.onloadend?.();
      });
    }
    readAsDataURL(blob: Blob): void {
      void blob.arrayBuffer().then((buf) => {
        this.result = `data:${blob.type || "application/octet-stream"};base64,${Buffer.from(buf).toString("base64")}`;
        this.onload?.();
        this.onloadend?.();
      });
    }
  }
  g["FileReader"] = NodeFileReader;
}

/** Fixture: primitive meshes, shared "palette" material (texture is attached by the normaliser), Placement extras. */
export function buildFixtureScene(): THREE.Scene {
  const scene = new THREE.Scene();
  const material = new THREE.MeshStandardMaterial({ name: "palette", color: 0xffffff });

  const make = (
    geometry: THREE.BufferGeometry,
    name: string,
    placementId: string,
    kind: string,
    x: number,
    z: number,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.position.set(x, 0, z);
    mesh.userData = { placementId, kind };
    return mesh;
  };

  const ground = new THREE.Group();
  ground.name = "ground";
  const plane = new THREE.PlaneGeometry(10, 10);
  plane.rotateX(-Math.PI / 2);
  ground.add(make(plane, "ground-0", "ground-0", "ground", 0, 0));

  const walls = new THREE.Group();
  walls.name = "walls";
  const formation = new THREE.Group();
  formation.name = "formation-0";
  formation.add(make(new THREE.BoxGeometry(2, 1, 0.5), "wall-0", "wall-0", "wall", 1, 1));
  formation.add(make(new THREE.BoxGeometry(4, 1, 0.5), "wall-1", "wall-1", "wall", -2, 3));
  walls.add(formation);

  const rocks = new THREE.Group();
  rocks.name = "trees";
  rocks.add(make(new THREE.SphereGeometry(0.5, 8, 6), "tree-0", "tree-0", "tree", 3, -3));

  scene.add(ground, walls, rocks);
  scene.updateMatrixWorld(true);
  return scene;
}

/** Raw GLTFExporter binary output. */
export async function exportRaw(scene: THREE.Object3D): Promise<Uint8Array> {
  ensureFileReader();
  const result = await new GLTFExporter().parseAsync(scene, {
    binary: true,
    onlyVisible: true,
    includeCustomExtensions: false,
  });
  if (!(result instanceof ArrayBuffer)) throw new Error("expected binary GLB output");
  return new Uint8Array(result);
}

/** Normaliser: fixed generator, original PNG bytes re-embedded as base colour, sorted resources. */
export async function normalise(raw: Uint8Array, paletteBytes: Uint8Array): Promise<Uint8Array> {
  const io = new WebIO();
  const doc: Document = await io.readBinary(raw);
  const root = doc.getRoot();
  root.getAsset().generator = FIXED_GENERATOR;

  const texture = doc
    .createTexture("palette")
    .setImage(paletteBytes)
    .setMimeType("image/png");
  for (const material of root.listMaterials()) {
    if (material.getName() === "palette") material.setBaseColorTexture(texture);
  }
  // Sorted resources: materials, meshes, accessors keep creation order from the exporter (plan order);
  // textures are a single merged entry. Nothing else to reorder in the fixture.
  return io.writeBinary(doc);
}

export async function exportNormalised(): Promise<Uint8Array> {
  const raw = await exportRaw(buildFixtureScene());
  return normalise(raw, loadPaletteBytes());
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export interface GlbChecks {
  readonly embedsTexture: boolean;
  readonly noExternalReference: boolean;
  readonly onlyBaseColourAndNormal: boolean;
  readonly extrasPreserved: boolean;
  readonly pngBytesIdentical: boolean;
}

export async function checkGlb(glb: Uint8Array, paletteBytes: Uint8Array): Promise<GlbChecks> {
  const io = new WebIO();
  const jsonDoc = await io.binaryToJSON(glb);
  const json = jsonDoc.json;
  const images = json.images ?? [];
  const embedsTexture =
    images.length >= 1 && images.every((i) => i.bufferView !== undefined && i.uri === undefined);
  const noExternalReference =
    (json.buffers ?? []).every((b) => b.uri === undefined) &&
    images.every((i) => i.uri === undefined);

  const doc = await io.readBinary(glb);
  const root = doc.getRoot();
  const onlyBaseColourAndNormal = root.listMaterials().every(
    (m) =>
      m.getEmissiveTexture() === null &&
      m.getOcclusionTexture() === null &&
      m.getMetallicRoughnessTexture() === null,
  );
  const placed = root
    .listNodes()
    .filter((n) => typeof (n.getExtras() as Record<string, unknown>)["placementId"] === "string");
  const extrasPreserved = placed.length === 4;
  const img = root.listTextures()[0]?.getImage();
  const pngBytesIdentical =
    img !== null &&
    img !== undefined &&
    img.length === paletteBytes.length &&
    sha256Hex(img) === sha256Hex(paletteBytes);

  return { embedsTexture, noExternalReference, onlyBaseColourAndNormal, extrasPreserved, pngBytesIdentical };
}
