import type { FileProbe } from '../../ports/file-probe.js';
import type { AssetEntry } from './types.js';

export type RegistryErrorCode =
  | 'missing-file'
  | 'empty-field'
  | 'duplicate-id'
  | 'credits-missing'
  | 'credits-pack-missing'
  | 'credits-licence-missing';

export interface RegistryError {
  readonly code: RegistryErrorCode;
  /** Asset id, or empty for credits errors. */
  readonly assetId: string;
  /** File path (missing-file, credits) or field name (empty-field), empty for duplicate-id. */
  readonly path: string;
  readonly message: string;
}

export type RegistryValidation =
  | { readonly ok: true }
  | { readonly ok: false; readonly errors: readonly RegistryError[] };

export interface ValidateRegistryOptions {
  readonly probe: FileProbe;
  /** Directory the entry paths are relative to. */
  readonly assetRoot: string;
  /** Path of the credits file as the probe understands it. */
  readonly creditsPath: string;
  /** Pack names that the credits file must name. */
  readonly requiredPacks: readonly string[];
  /** Licence statement that the credits file must contain. */
  readonly requiredLicence?: string;
}

const DEFAULT_LICENCE = 'CC0 1.0';

function join(a: string, b: string): string {
  if (a === '') return b;
  return a.endsWith('/') ? `${a}${b}` : `${a}/${b}`;
}

function dirOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
}

function isBlank(v: unknown): boolean {
  return typeof v !== 'string' || v.trim() === '';
}

/** Checks every entry and the credits file, collecting all errors before returning. */
export function validateRegistry(
  entries: readonly AssetEntry[],
  options: ValidateRegistryOptions,
): RegistryValidation {
  const { probe, assetRoot, creditsPath, requiredPacks } = options;
  const licence = options.requiredLicence ?? DEFAULT_LICENCE;
  const errors: RegistryError[] = [];
  const seen = new Set<string>();

  const empty = (e: AssetEntry, field: string): void => {
    errors.push({
      code: 'empty-field',
      assetId: e.id,
      path: field,
      message: `Asset "${e.id}": field "${field}" is empty`,
    });
  };
  const missing = (e: AssetEntry, path: string): void => {
    errors.push({
      code: 'missing-file',
      assetId: e.id,
      path,
      message: `Asset "${e.id}": file "${path}" does not exist`,
    });
  };

  for (const e of entries) {
    if (seen.has(e.id)) {
      errors.push({
        code: 'duplicate-id',
        assetId: e.id,
        path: 'id',
        message: `Asset "${e.id}": duplicate id`,
      });
    }
    seen.add(e.id);

    if (isBlank(e.id)) empty(e, 'id');
    if (isBlank(e.pack)) empty(e, 'pack');
    if (isBlank(e.sourcePath)) empty(e, 'sourcePath');
    if (isBlank(e.format)) empty(e, 'format');
    if (isBlank(e.license)) empty(e, 'license');
    if (e.placementKinds.length === 0) empty(e, 'placementKinds');
    if (isBlank(e.material.baseColorTexture)) empty(e, 'material.baseColorTexture');
    if (isBlank(e.material.tint)) empty(e, 'material.tint');
    if (isBlank(e.material.dominantColor)) empty(e, 'material.dominantColor');
    e.dependencies.forEach((d, i) => {
      if (isBlank(d)) empty(e, `dependencies[${i}]`);
    });

    if (!isBlank(e.sourcePath)) {
      const full = join(assetRoot, e.sourcePath);
      if (!probe.exists(full)) missing(e, full);
      const base = dirOf(e.sourcePath);
      for (const d of e.dependencies) {
        if (isBlank(d)) continue;
        const dep = join(assetRoot, join(base, d));
        if (!probe.exists(dep)) missing(e, dep);
      }
    }
  }

  const credits = probe.readText(creditsPath);
  if (credits === undefined) {
    errors.push({
      code: 'credits-missing',
      assetId: '',
      path: creditsPath,
      message: `Credits file "${creditsPath}" is missing or unreadable`,
    });
  } else {
    for (const pack of requiredPacks) {
      if (!credits.includes(pack)) {
        errors.push({
          code: 'credits-pack-missing',
          assetId: '',
          path: creditsPath,
          message: `Credits file "${creditsPath}" does not name the pack "${pack}"`,
        });
      }
    }
    if (!credits.includes(licence)) {
      errors.push({
        code: 'credits-licence-missing',
        assetId: '',
        path: creditsPath,
        message: `Credits file "${creditsPath}" does not contain the "${licence}" statement`,
      });
    }
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}
