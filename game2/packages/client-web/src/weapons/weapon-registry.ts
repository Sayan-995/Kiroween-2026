export type WeaponIconSource =
  | { readonly kind: 'render'; readonly widthPx: number; readonly heightPx: number }
  | { readonly kind: 'file'; readonly url: string };

export interface WeaponDef {
  readonly id: string;
  readonly name: string;
  /** Id of the model the icon is rendered from (see `weapon-icon.ts` and the model loaders in the match mode). */
  readonly model: string;
  readonly icon: WeaponIconSource;
}

/** The list of weapons in `config/weapons.json` and which one the player holds. */
export interface WeaponRegistry {
  current(): WeaponDef;
  get(id: string): WeaponDef | undefined;
  list(): readonly WeaponDef[];
}

export type WeaponRegistryResult = { readonly ok: true; readonly value: WeaponRegistry } | { readonly ok: false; readonly errors: readonly string[] };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const WEAPON_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;

function parseIcon(raw: unknown, where: string, errors: string[]): WeaponIconSource | undefined {
  if (!isRecord(raw)) {
    errors.push(`${where}.icon must be an object`);
    return undefined;
  }
  if (raw['kind'] === 'render') {
    const { widthPx, heightPx } = raw;
    if (typeof widthPx !== 'number' || typeof heightPx !== 'number' || !(widthPx > 0) || !(heightPx > 0) || widthPx > 2048 || heightPx > 2048) {
      errors.push(`${where}.icon needs widthPx and heightPx between 1 and 2048`);
      return undefined;
    }
    return { kind: 'render', widthPx, heightPx };
  }
  if (raw['kind'] === 'file') {
    if (typeof raw['url'] !== 'string' || raw['url'] === '') {
      errors.push(`${where}.icon.url must be a text`);
      return undefined;
    }
    return { kind: 'file', url: raw['url'] };
  }
  errors.push(`${where}.icon.kind must be "render" or "file"`);
  return undefined;
}

/** Reads `config/weapons.json`. Every wrong key is reported. */
export function parseWeaponRegistry(raw: unknown): WeaponRegistryResult {
  const errors: string[] = [];
  if (!isRecord(raw)) return { ok: false, errors: ['weapons.json must be an object'] };
  const weapons = raw['weapons'];
  if (!isRecord(weapons)) return { ok: false, errors: ['weapons must be an object'] };
  const defs: WeaponDef[] = [];
  for (const [id, entry] of Object.entries(weapons)) {
    const where = `weapons.${id}`;
    if (!WEAPON_ID.test(id)) errors.push(`${where}: the id must be letters, digits, "_" or "-"`);
    if (!isRecord(entry)) {
      errors.push(`${where} must be an object`);
      continue;
    }
    const name = entry['name'];
    const model = entry['model'];
    if (typeof name !== 'string' || name === '') errors.push(`${where}.name must be a text`);
    if (typeof model !== 'string' || model === '') errors.push(`${where}.model must be a text`);
    const icon = parseIcon(entry['icon'], where, errors);
    if (typeof name === 'string' && typeof model === 'string' && icon !== undefined) defs.push({ id, name, model, icon });
  }
  const initial = raw['default'];
  if (typeof initial !== 'string' || !defs.some((d) => d.id === initial)) errors.push('"default" must name one of the weapons');
  if (errors.length > 0 || typeof initial !== 'string') return { ok: false, errors };

  const currentId = initial;
  const byId = new Map(defs.map((d) => [d.id, d] as const));
  return {
    ok: true,
    value: {
      current: () => byId.get(currentId) ?? defs[0]!,
      get: (id) => byId.get(id),
      list: () => defs,
    },
  };
}
