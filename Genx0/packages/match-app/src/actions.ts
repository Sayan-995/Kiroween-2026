import type { ActionSpec, Schema } from '@syncengine/contracts';
import { z } from 'zod';
import { DISPLAY_NAME_PATTERN, FORM_NAME_PATTERN, MATCH_ID_PATTERN } from './rules.js';

const id = z.string().regex(MATCH_ID_PATTERN);

const joinSchema = z.strictObject({
  session: id,
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  mode: z.enum(['create', 'join']),
  name: z.string().regex(DISPLAY_NAME_PATTERN),
});
const leaveSchema = z.strictObject({ session: id });
/** `distanceCm`: how far the shooter was from the point hit, which lowers the damage (see `hitDamage`). */
const hitSchema = z.strictObject({ target: id, part: z.enum(['head', 'body', 'arm', 'leg']), distanceCm: z.number().int().min(0).max(1_000_000) });
const respawnSchema = z.strictObject({});
const transformSchema = z.strictObject({ to: z.string().regex(FORM_NAME_PATTERN) });
const pickupSchema = z.strictObject({ kit: z.number().int().min(0).max(15) });
const ammoSchema = z.strictObject({ pack: z.number().int().min(0).max(15) });
const startSchema = z.strictObject({});
const reopenSchema = z.strictObject({});
const biteSchema = z.strictObject({ target: id });
const succumbSchema = z.strictObject({ target: id });

/** Adapts a zod schema to SyncEngine's schema port. */
function port(schema: z.ZodType): Schema {
  return {
    safeParse(value) {
      const parsed = schema.safeParse(value);
      if (parsed.success) return { success: true };
      return { success: false, message: parsed.error.issues.map((i) => `${i.path.join('.') || '(payload)'}: ${i.message}`).join('; ') };
    },
  };
}

/**
 * The action registry. No action declares conflict `paths`: every action is judged against the latest state,
 * so two players acting at the same time never reject each other.
 */
export const MATCH_ACTIONS: Readonly<Record<string, ActionSpec>> = Object.freeze({
  join: { schema: port(joinSchema) },
  leave: { schema: port(leaveSchema) },
  hit: { schema: port(hitSchema) },
  respawn: { schema: port(respawnSchema) },
  transform: { schema: port(transformSchema) },
  pickup: { schema: port(pickupSchema) },
  ammo: { schema: port(ammoSchema) },
  start: { schema: port(startSchema) },
  reopen: { schema: port(reopenSchema) },
  bite: { schema: port(biteSchema) },
  succumb: { schema: port(succumbSchema) },
});
