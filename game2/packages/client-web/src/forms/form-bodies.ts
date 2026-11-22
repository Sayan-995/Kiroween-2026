import { SOLDIER_FORM } from '@game2/contracts';
import type { FormId } from '@game2/contracts';
import type { FormRegistry, FormSpec } from '@game2/sim';
import type { BodyFactory } from '../view/character/actor-body.js';
import { createEagleBodyFactory, loadEagleModel } from '../view/character/eagle-body.js';
import { createKongBodyFactory, loadKongModel } from '../view/character/kong-body.js';
import { createSnakeBodyFactory, loadSnakeModel } from '../view/character/snake-body.js';
import type { KongSurroundings } from '../view/character/kong-body.js';
import type { TextureSource } from '../view/texture-source.js';
import { startEarly } from '../start-early.js';

interface BodyLoaderContext {
  readonly spec: FormSpec;
  /** Base URL of the prepared assets, for example `/assets`. */
  readonly assetBase: string;
  readonly textures: TextureSource | undefined;
  readonly surroundings: KongSurroundings;
}

/** Loads whatever a form's body needs and returns its factory. Rejects when the files cannot be loaded. */
type BodyLoader = (context: BodyLoaderContext) => Promise<BodyFactory>;

/** The URL of a form's model file under the prepared assets. */
const modelUrl = (spec: FormSpec, assetBase: string): string => {
  const asset = spec.asset;
  if (asset === undefined) throw new Error('the form has no asset');
  return `${assetBase}/${asset.folder}/${asset.model}`;
};

/** The bodies of the animals, by form id. A new animal adds one entry here and one entry in `config/forms.json`. */
const BODY_LOADERS: Readonly<Record<FormId, BodyLoader>> = {
  eagle: async ({ spec, assetBase, textures }) => createEagleBodyFactory(await loadEagleModel(modelUrl(spec, assetBase), textures), spec.posture),
  snake: async ({ spec, assetBase }) => {
    // The skin pictures named in the form's `asset.files`; without both the snake keeps the model's flat colours.
    const files = spec.asset?.files;
    const folder = `${assetBase}/${spec.asset?.folder ?? ''}`;
    const skin = files?.['skin'] !== undefined && files['eye'] !== undefined ? { skin: `${folder}/${files['skin']}`, eye: `${folder}/${files['eye']}` } : undefined;
    return createSnakeBodyFactory(await loadSnakeModel(modelUrl(spec, assetBase), skin));
  },
  kong: async ({ spec, assetBase, textures, surroundings }) => createKongBodyFactory(await loadKongModel(spec, assetBase, textures), spec, surroundings),
};

export interface FormBodies {
  /** One factory per form that can be drawn. */
  readonly bodies: ReadonlyMap<FormId, BodyFactory>;
  /** Forms whose bodies failed to load, with the reason. */
  readonly failures: ReadonlyMap<FormId, string>;
}

/**
 * Starts loading the body of every form in the registry now (all at the same time) and returns the step that collects
 * them. The soldier's factory comes from the character assets, which are given when the bodies are collected.
 */
export function startFormBodies(registry: FormRegistry, assetBase: string, textures?: TextureSource, surroundings: KongSurroundings = {}): (soldier: BodyFactory | undefined) => Promise<FormBodies> {
  const started = registry.ids().flatMap((id): { id: FormId; body: Promise<BodyFactory> | undefined }[] => {
    if (id === SOLDIER_FORM) return [];
    const loader = BODY_LOADERS[id];
    return [{ id, body: loader === undefined ? undefined : startEarly(() => loader({ spec: registry.spec(id), assetBase, textures, surroundings })) }];
  });
  return async (soldier) => {
    const bodies = new Map<FormId, BodyFactory>();
    const failures = new Map<FormId, string>();
    if (soldier !== undefined) bodies.set(SOLDIER_FORM, soldier);
    for (const { id, body } of started) {
      if (body === undefined) {
        failures.set(id, 'no body is defined for this form');
        continue;
      }
      try {
        bodies.set(id, await body);
      } catch (cause) {
        failures.set(id, String(cause));
      }
    }
    return { bodies, failures };
  };
}
/** Makes the body factories of every form in the registry. The soldier's factory comes from the character assets. */
export function loadFormBodies(registry: FormRegistry, soldier: BodyFactory | undefined, assetBase: string, textures?: TextureSource, surroundings: KongSurroundings = {}): Promise<FormBodies> {
  return startFormBodies(registry, assetBase, textures, surroundings)(soldier);
}
