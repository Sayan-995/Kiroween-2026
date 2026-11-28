import { SOLDIER_FORM } from '@game2/contracts';
import type { FormId, MovementConfig } from '@game2/contracts';
import type { ActorHitbox } from '../hit-test.js';
import { createSoldierSpec, DEFAULT_TRANSFORM_SETTINGS } from './form-spec.js';
import type { BiteConfig, DiveConfig, FormSpec, FormsConfig, JumpChargeConfig, TransformSettings } from './form-spec.js';

/**
 * The table of forms. It is the only place that lists form ids: movement, view, camera and HUD code ask it
 * for a form by id and never compare with a literal such as 'eagle'.
 */
export interface FormRegistry {
  readonly transform: TransformSettings;
  /** Every form id, in the order that the transform key cycles through, the soldier first. */
  ids(): readonly FormId[];
  has(id: FormId): boolean;
  /** Throws for an unknown id. Use `has` where an id enters the game. */
  spec(id: FormId): FormSpec;
  /** The next form after `id` among `allowed` (all forms when omitted), wrapping around. Returns `id` when there is no other. */
  next(id: FormId, allowed?: readonly FormId[]): FormId;
  hitboxFor(id: FormId): ActorHitbox;
  /** The dive ability of the first form that has one (its cooldown is one per player, shared by every form). */
  dive(): DiveConfig | undefined;
  /** The bite of the first form that has one (its cooldown is one per player, shared by every form). */
  bite(): BiteConfig | undefined;
  /** The aimed leap of the first form that has one (its cooldown is one per player, shared by every form). */
  leap(): JumpChargeConfig | undefined;
}

export function createFormRegistry(config?: FormsConfig, soldierGround?: MovementConfig): FormRegistry {
  const forms: readonly FormSpec[] = config?.forms ?? (soldierGround ? [createSoldierSpec(soldierGround)] : []);
  if (forms.length === 0 || forms[0]?.id !== SOLDIER_FORM) throw new Error('The form registry needs the soldier as its first form.');
  const byId = new Map(forms.map((form) => [form.id, form] as const));
  const order = forms.map((form) => form.id);
  const dive = forms.find((form) => form.dive !== undefined)?.dive;
  const bite = forms.find((form) => form.bite !== undefined)?.bite;
  const leap = forms.find((form) => form.jumpCharge !== undefined)?.jumpCharge;

  return {
    transform: config?.transform ?? DEFAULT_TRANSFORM_SETTINGS,
    ids: () => order,
    has: (id) => byId.has(id),
    spec(id): FormSpec {
      const found = byId.get(id);
      if (found === undefined) throw new Error(`Unknown form "${id}".`);
      return found;
    },
    next(id, allowed): FormId {
      const start = order.indexOf(id);
      for (let step = 1; step <= order.length; step += 1) {
        const candidate = order[(start + step) % order.length];
        if (candidate !== undefined && (allowed === undefined || allowed.includes(candidate))) return candidate;
      }
      return id;
    },
    hitboxFor(id): ActorHitbox {
      const found = byId.get(id) ?? forms[0];
      if (found === undefined) throw new Error('The form registry is empty.');
      return found.hitbox;
    },
    dive: () => dive,
    bite: () => bite,
    leap: () => leap,
  };
}
