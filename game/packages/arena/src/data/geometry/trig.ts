/** Scale of the sine and cosine tables. */
export const TRIG_SCALE = 1_000_000;

/** sin(d) x 1,000,000 rounded, for d = 0..90 whole degrees. */
const QUARTER_SINE: readonly number[] = Object.freeze([
  0, 17452, 34899, 52336, 69756, 87156, 104528,
  121869, 139173, 156434, 173648, 190809, 207912, 224951,
  241922, 258819, 275637, 292372, 309017, 325568, 342020,
  358368, 374607, 390731, 406737, 422618, 438371, 453990,
  469472, 484810, 500000, 515038, 529919, 544639, 559193,
  573576, 587785, 601815, 615661, 629320, 642788, 656059,
  669131, 681998, 694658, 707107, 719340, 731354, 743145,
  754710, 766044, 777146, 788011, 798636, 809017, 819152,
  829038, 838671, 848048, 857167, 866025, 874620, 882948,
  891007, 898794, 906308, 913545, 920505, 927184, 933580,
  939693, 945519, 951057, 956305, 961262, 965926, 970296,
  974370, 978148, 981627, 984808, 987688, 990268, 992546,
  994522, 996195, 997564, 998630, 999391, 999848, 1000000,
]);

function sineAt(degree: number): number {
  if (degree <= 90) return QUARTER_SINE[degree] as number;
  if (degree <= 180) return QUARTER_SINE[180 - degree] as number;
  return -sineAt(degree - 180);
}

function buildSine(): readonly number[] {
  const out: number[] = [];
  for (let d = 0; d < 360; d += 1) out.push(sineAt(d));
  return Object.freeze(out);
}

/** 360 entries, sin(d degrees) x 1,000,000. */
export const SINE_TABLE: readonly number[] = buildSine();

function buildCosine(): readonly number[] {
  const out: number[] = [];
  for (let d = 0; d < 360; d += 1) out.push(SINE_TABLE[(d + 90) % 360] as number);
  return Object.freeze(out);
}

/** 360 entries, cos(d degrees) x 1,000,000. */
export const COSINE_TABLE: readonly number[] = buildCosine();

/** Reduce a whole-degree angle to 0..359. Throws on a non-integer angle. */
export function normalizeDeg(deg: number): number {
  if (!Number.isInteger(deg)) {
    throw new RangeError(`yawDeg must be a whole number of degrees, got ${deg}`);
  }
  return ((deg % 360) + 360) % 360;
}

/** Scaled sine for a whole-degree angle of any size. */
export function sinScaled(deg: number): number {
  return SINE_TABLE[normalizeDeg(deg)] as number;
}

/** Scaled cosine for a whole-degree angle of any size. */
export function cosScaled(deg: number): number {
  return COSINE_TABLE[normalizeDeg(deg)] as number;
}
