import { err, ok } from '@game2/contracts';
import type { Bounds3, ByteSource, CollisionMesh, Result } from '@game2/contracts';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { z } from 'zod';

/** Layout of the binary file: float32 positions, then uint32 indices, little endian. A layout change bumps this. */
export const COLLISION_FORMAT_VERSION = 1;

export interface CollisionManifest {
  readonly formatVersion: 1;
  readonly source: { readonly name: string; readonly sha256: string };
  readonly nodes: readonly string[];
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly bounds: Bounds3;
  readonly binary: { readonly name: string; readonly byteLength: number; readonly sha256: string };
}

export interface CollisionFileError {
  readonly code: 'UNREADABLE' | 'BAD_MANIFEST' | 'UNSUPPORTED_VERSION' | 'LENGTH_MISMATCH' | 'HASH_MISMATCH';
  /** The manifest field or file that failed. */
  readonly field: string;
  readonly message: string;
}

export function sha256Hex(bytes: Uint8Array): string {
  return bytesToHex(sha256(bytes));
}

const vec3 = z.strictObject({ x: z.number(), y: z.number(), z: z.number() });
const hex = z.string().regex(/^[0-9a-f]{64}$/);
const manifestSchema = z.strictObject({
  formatVersion: z.number(),
  source: z.strictObject({ name: z.string().min(1), sha256: hex }),
  nodes: z.array(z.string().min(1)),
  vertexCount: z.number().int().min(0),
  triangleCount: z.number().int().min(0),
  bounds: z.strictObject({ min: vec3, max: vec3 }),
  binary: z.strictObject({ name: z.string().min(1), byteLength: z.number().int().min(0), sha256: hex }),
});

const BYTES_PER_VERTEX = 12;
const BYTES_PER_TRIANGLE = 12;

export function expectedByteLength(vertexCount: number, triangleCount: number): number {
  return BYTES_PER_VERTEX * vertexCount + BYTES_PER_TRIANGLE * triangleCount;
}

/** Writes the binary part. Explicit little endian, so the bytes do not depend on the platform. */
export function encodeCollisionBinary(positions: Float32Array, indices: Uint32Array): Uint8Array {
  const out = new Uint8Array(positions.length * 4 + indices.length * 4);
  const view = new DataView(out.buffer);
  let offset = 0;
  for (let i = 0; i < positions.length; i += 1) {
    view.setFloat32(offset, positions[i] ?? 0, true);
    offset += 4;
  }
  for (let i = 0; i < indices.length; i += 1) {
    view.setUint32(offset, indices[i] ?? 0, true);
    offset += 4;
  }
  return out;
}

/** Canonical manifest text: fixed key order, two-space indent, trailing newline. */
export function encodeManifest(manifest: CollisionManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

function isLittleEndian(): boolean {
  return new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
}

/** Reads and checks a Collision_File: version, byte length and both hashes. */
export async function readCollisionFile(
  source: ByteSource,
  manifestName: string,
): Promise<Result<{ manifest: CollisionManifest; mesh: CollisionMesh }, CollisionFileError>> {
  if (!isLittleEndian()) {
    return err({ code: 'UNREADABLE', field: 'platform', message: 'Only little-endian platforms are supported' });
  }
  let manifestBytes: Uint8Array;
  try {
    manifestBytes = await source.read(manifestName);
  } catch (cause) {
    return err({ code: 'UNREADABLE', field: manifestName, message: `Cannot read ${manifestName}: ${String(cause)}` });
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(manifestBytes));
  } catch {
    return err({ code: 'BAD_MANIFEST', field: manifestName, message: `${manifestName} is not valid JSON` });
  }
  const versionField = typeof json === 'object' && json !== null ? (json as { formatVersion?: unknown }).formatVersion : undefined;
  if (versionField !== COLLISION_FORMAT_VERSION) {
    return err({
      code: 'UNSUPPORTED_VERSION',
      field: 'formatVersion',
      message: `Unsupported collision format version ${String(versionField)} (supported: ${COLLISION_FORMAT_VERSION})`,
    });
  }
  const parsed = manifestSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue === undefined ? manifestName : issue.path.map(String).join('.');
    return err({ code: 'BAD_MANIFEST', field, message: `Invalid manifest field ${field}` });
  }
  const manifest = parsed.data as unknown as CollisionManifest;

  let binary: Uint8Array;
  try {
    binary = await source.read(manifest.binary.name);
  } catch (cause) {
    return err({ code: 'UNREADABLE', field: manifest.binary.name, message: `Cannot read ${manifest.binary.name}: ${String(cause)}` });
  }
  const expected = expectedByteLength(manifest.vertexCount, manifest.triangleCount);
  if (manifest.binary.byteLength !== expected) {
    return err({ code: 'LENGTH_MISMATCH', field: 'binary.byteLength', message: `binary.byteLength ${manifest.binary.byteLength} does not match the counts (${expected})` });
  }
  if (binary.byteLength !== manifest.binary.byteLength) {
    return err({ code: 'LENGTH_MISMATCH', field: 'binary.byteLength', message: `${manifest.binary.name} has ${binary.byteLength} bytes, the manifest says ${manifest.binary.byteLength}` });
  }
  if (sha256Hex(binary) !== manifest.binary.sha256) {
    return err({ code: 'HASH_MISMATCH', field: 'binary.sha256', message: `${manifest.binary.name} does not match binary.sha256` });
  }

  // Copy into an aligned buffer so typed array views are valid whatever the offset of the input bytes.
  const aligned = binary.slice().buffer;
  const positions = new Float32Array(aligned, 0, manifest.vertexCount * 3);
  const indices = new Uint32Array(aligned, manifest.vertexCount * BYTES_PER_VERTEX, manifest.triangleCount * 3);
  return ok({ manifest, mesh: { positions, indices, bounds: manifest.bounds } });
}
