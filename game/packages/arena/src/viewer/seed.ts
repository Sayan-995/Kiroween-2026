export const MAX_SEED = 4294967295;

export type SeedResult =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly error: string };

/** Accepts a non-empty string of ASCII decimal digits whose value is at most 4294967295. */
export function parseSeed(text: string): SeedResult {
  if (text.length === 0) {
    return { ok: false, error: 'Seed is empty' };
  }
  if (!/^[0-9]+$/.test(text)) {
    return { ok: false, error: 'Seed must contain only decimal digits' };
  }
  const trimmed = text.replace(/^0+(?=[0-9])/, '');
  // More than 10 significant digits always exceeds the maximum; this also avoids precision loss.
  if (trimmed.length > 10) {
    return { ok: false, error: `Seed must be at most ${MAX_SEED}` };
  }
  const value = Number(trimmed);
  if (value > MAX_SEED) {
    return { ok: false, error: `Seed must be at most ${MAX_SEED}` };
  }
  return { ok: true, value };
}
