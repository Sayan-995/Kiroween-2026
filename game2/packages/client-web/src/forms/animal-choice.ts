import { SOLDIER_FORM } from '@game2/contracts';
import type { FormId } from '@game2/contracts';
import type { FormedPlayerSim, FormRegistry } from '@game2/sim';

/** One animal the player can pick in the T wheel. */
export interface AnimalOption {
  readonly id: FormId;
  /** The name shown to the player. */
  readonly label: string;
  /** One line about how it moves. */
  readonly detail: string;
}

const capital = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1);

/**
 * The animals of `config/forms.json` that have a model in the assets, in the file's order. Adding an animal folder
 * under `assets/animals` and its entry in that file (and a body in `form-bodies.ts`) puts it in this list.
 */
export function animalOptions(registry: FormRegistry): readonly AnimalOption[] {
  return registry
    .ids()
    .filter((id) => id !== SOLDIER_FORM && registry.spec(id).asset !== undefined)
    .map((id) => ({ id, label: capital(id), detail: registry.spec(id).locomotion === 'flier' ? 'Flies over the island' : 'Moves along the ground' }));
}

/**
 * Makes `wanted` the animal that T turns the player into (the first usable one when `wanted` is undefined). When it cannot be used (its model did not load, or the match
 * does not allow it), the first usable animal is taken instead. `allowed` limits the choice, for example to the match
 * rules. Returns the animal in use, or undefined when there is none.
 */
export function applyAnimalChoice(sim: FormedPlayerSim, wanted: FormId | undefined, allowed?: readonly FormId[]): FormId | undefined {
  const usable = (id: FormId): boolean => allowed === undefined || allowed.includes(id);
  if (wanted !== undefined && usable(wanted) && sim.chooseAnimal(wanted)) return wanted;
  for (const id of sim.enabledForms) {
    if (id !== SOLDIER_FORM && usable(id) && sim.chooseAnimal(id)) return id;
  }
  return undefined;
}
