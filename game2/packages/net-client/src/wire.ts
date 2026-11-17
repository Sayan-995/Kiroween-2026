import type { PoseSample, ShotNotice, Vec3 } from '@game2/contracts';
import { MOTION_NAMES } from '@game2/contracts';
import { FORM_NAME_PATTERN, MATCH_ID_PATTERN } from '@game2/match-app';

/** Version of the pose and shot messages. Bump it when a field changes; receivers ignore other versions. */
export const WIRE_VERSION = 2;

/** Generous limits of what a believable message may say. Anything outside is ignored. */
const MAX_HORIZONTAL = 1000;
const MIN_HEIGHT = -500;
const MAX_HEIGHT = 1000;
const MAX_SPEED = 200;
const MAX_ANGLE = 1e6;
const MAX_COUNTER = 2_000_000_000;

/** Three decimals are millimetres, which is far finer than anyone can see. */
const round = (value: number): number => Math.round(value * 1000) / 1000;

export function encodePose(pose: PoseSample): Record<string, number | string> {
  return {
    v: WIRE_VERSION,
    n: pose.seq,
    t: round(pose.sentAtMs),
    x: round(pose.position.x),
    y: round(pose.position.y),
    z: round(pose.position.z),
    vx: round(pose.velocity.x),
    vy: round(pose.velocity.y),
    vz: round(pose.velocity.z),
    yaw: round(pose.yaw),
    pitch: round(pose.pitch),
    g: pose.grounded ? 1 : 0,
    f: pose.firing ? 1 : 0,
    r: pose.reloading ? 1 : 0,
    c: pose.respawns,
    fm: pose.form,
    mo: pose.motion,
  };
}

/** The `k` field names the kind. The server adds `p`, the sender's player id. */
export function poseMessage(pose: PoseSample): Record<string, number | string> {
  return { k: 'pose', ...encodePose(pose) };
}

export function shotMessage(shot: ShotNotice): Record<string, number | string> {
  const message: Record<string, number | string> = {
    k: 'shot',
    v: WIRE_VERSION,
    ox: round(shot.origin.x),
    oy: round(shot.origin.y),
    oz: round(shot.origin.z),
    ex: round(shot.end.x),
    ey: round(shot.end.y),
    ez: round(shot.end.z),
  };
  if (shot.surfaceNormal !== null) {
    message['nx'] = round(shot.surfaceNormal.x);
    message['ny'] = round(shot.surfaceNormal.y);
    message['nz'] = round(shot.surfaceNormal.z);
  }
  return message;
}

export type DecodedMessage =
  | { readonly kind: 'pose'; readonly from: string; readonly pose: PoseSample }
  | { readonly kind: 'shot'; readonly from: string; readonly shot: ShotNotice };

type Fields = Readonly<Record<string, unknown>>;

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const within = (value: unknown, min: number, max: number): value is number => finite(value) && value >= min && value <= max;
const counter = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_COUNTER;
const flag = (value: unknown): value is 0 | 1 => value === 0 || value === 1;

function point(fields: Fields, x: string, y: string, z: string): Vec3 | undefined {
  const px = fields[x];
  const py = fields[y];
  const pz = fields[z];
  return within(px, -MAX_HORIZONTAL, MAX_HORIZONTAL) && within(py, MIN_HEIGHT, MAX_HEIGHT) && within(pz, -MAX_HORIZONTAL, MAX_HORIZONTAL)
    ? { x: px, y: py, z: pz }
    : undefined;
}

function velocity(fields: Fields): Vec3 | undefined {
  const vx = fields['vx'];
  const vy = fields['vy'];
  const vz = fields['vz'];
  return within(vx, -MAX_SPEED, MAX_SPEED) && within(vy, -MAX_SPEED, MAX_SPEED) && within(vz, -MAX_SPEED, MAX_SPEED) ? { x: vx, y: vy, z: vz } : undefined;
}

/**
 * Reads one ephemeral payload from another player. The payload is untrusted: every field is checked, and anything
 * that is not a pose or a shot of the current version with believable numbers and known names gives `undefined`.
 */
export function decodeEphemeral(payload: unknown): DecodedMessage | undefined {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return undefined;
  const fields = payload as Fields;
  if (fields['v'] !== WIRE_VERSION) return undefined;
  const from = fields['p'];
  if (typeof from !== 'string' || !MATCH_ID_PATTERN.test(from)) return undefined;

  if (fields['k'] === 'pose') {
    const position = point(fields, 'x', 'y', 'z');
    const speed = velocity(fields);
    const { n, t, yaw, pitch, g, f, r, c, fm, mo } = fields;
    if (position === undefined || speed === undefined) return undefined;
    if (!counter(n) || !within(t, 0, 1e12) || !within(yaw, -MAX_ANGLE, MAX_ANGLE) || !within(pitch, -2, 2) || !flag(g) || !flag(f) || !flag(r) || !counter(c)) return undefined;
    if (typeof fm !== 'string' || !FORM_NAME_PATTERN.test(fm) || typeof mo !== 'string' || !MOTION_NAMES.includes(mo)) return undefined;
    return {
      kind: 'pose',
      from,
      pose: { seq: n, sentAtMs: t, position, velocity: speed, yaw, pitch, grounded: g === 1, firing: f === 1, reloading: r === 1, respawns: c, form: fm, motion: mo },
    };
  }

  if (fields['k'] === 'shot') {
    const origin = point(fields, 'ox', 'oy', 'oz');
    const end = point(fields, 'ex', 'ey', 'ez');
    if (origin === undefined || end === undefined) return undefined;
    const hasNormal = fields['nx'] !== undefined || fields['ny'] !== undefined || fields['nz'] !== undefined;
    let surfaceNormal: Vec3 | null = null;
    if (hasNormal) {
      const { nx, ny, nz } = fields;
      if (!within(nx, -1.01, 1.01) || !within(ny, -1.01, 1.01) || !within(nz, -1.01, 1.01)) return undefined;
      surfaceNormal = { x: nx, y: ny, z: nz };
    }
    return { kind: 'shot', from, shot: { origin, end, surfaceNormal } };
  }
  return undefined;
}
