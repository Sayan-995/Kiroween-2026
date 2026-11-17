import type { MovementConfig } from '@game2/contracts';
import { createFormRegistry, resolveFormsConfig } from '@game2/sim';
import type { FormRegistry } from '@game2/sim';
// Edit config/forms.json and reload the page: Vite reads it directly, no asset step (the model files do need `pnpm assets:prepare`).
import formsConfigFile from '../../../../config/forms.json';

export interface LoadedForms {
  readonly registry: FormRegistry;
  /** Problems to show in the HUD. When the file is invalid the registry holds only the soldier. */
  readonly warnings: readonly string[];
}

/** Reads and validates `config/forms.json`. An invalid file leaves the game with the soldier only, and says why. */
export function loadForms(soldierGround: MovementConfig): LoadedForms {
  const resolved = resolveFormsConfig(formsConfigFile, soldierGround);
  if (resolved.ok) return { registry: createFormRegistry(resolved.value), warnings: [] };
  return {
    registry: createFormRegistry(undefined, soldierGround),
    warnings: [`Invalid config/forms.json, only the soldier is available: ${resolved.error.map((e) => `${e.key}: ${e.message}`).join('; ')}`],
  };
}
