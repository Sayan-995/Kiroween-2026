import type { ArenaConfig, CountSpec, ThemeConfig } from '../../ports/arena-config.js';
import type { Hasher } from '../../ports/hasher.js';
import { formatMilli, toMilli } from './units.js';

function dec(x: number): string {
  const m = toMilli(x);
  if (m === undefined) throw new RangeError(`not a decimal with at most 3 fractional digits: ${String(x)}`);
  return formatMilli(m);
}

const str = (s: string): string => JSON.stringify(s);
const strList = (xs: readonly string[]): string => `[${xs.map(str).join(',')}]`;
const decOrAuto = (v: number | 'auto'): string => (v === 'auto' ? '"auto"' : dec(v));

function count(c: CountSpec): string {
  return c.mode === 'absolute'
    ? `{"mode":"absolute","min":${c.min},"max":${c.max}}`
    : `{"mode":"density","per100m2":${dec(c.per100m2)}}`;
}

function theme(t: ThemeConfig): string {
  return (
    `{"id":${str(t.id)},"ground":${str(t.ground)},"boundary":${str(t.boundary)},` +
    `"wallSegments":${strList(t.wallSegments)},"bush":${strList(t.bush)},"tree":${strList(t.tree)},` +
    `"rock":${strList(t.rock)},"plant":${strList(t.plant)},"barrel":${strList(t.barrel)},"crate":${strList(t.crate)}}`
  );
}

/**
 * Canonical JSON text of a config: fixed key order, no whitespace, no trailing newline,
 * metres as decimals with at most 3 fractional digits and no exponent.
 */
export function printConfig(c: ArenaConfig): string {
  const k = c.counts;
  return (
    `{"configVersion":${c.configVersion},"id":${str(c.id)},` +
    `"size":{"width":${dec(c.size.width)},"depth":${dec(c.size.depth)}},` +
    `"boundary":{"height":${dec(c.boundary.height)},"thickness":${dec(c.boundary.thickness)}},` +
    `"ground":{"tileSize":${dec(c.ground.tileSize)},"tintRange":${dec(c.ground.tintRange)},"variation":${c.ground.variation ? 'true' : 'false'}},` +
    `"centerZone":{"radius":${decOrAuto(c.centerZone.radius)}},` +
    `"corridors":{"width":${decOrAuto(c.corridors.width)},"crossLinkRings":${c.corridors.crossLinkRings === 'auto' ? '"auto"' : String(c.corridors.crossLinkRings)},"zoneLayout":${str(c.corridors.zoneLayout)}},` +
    `"agentRadius":${dec(c.agentRadius)},"reachabilityCell":${decOrAuto(c.reachabilityCell)},` +
    `"counts":{"wallFormations":${count(k.wallFormations)},"wallShapes":${strList(k.wallShapes)},` +
    `"bushClusters":${count(k.bushClusters)},"trees":${count(k.trees)},"rocks":${count(k.rocks)},"plants":${count(k.plants)},` +
    `"barrels":${count(k.barrels)},"crates":${count(k.crates)},"coverGroups":${count(k.coverGroups)}},` +
    `"theme":${theme(c.theme)},"triangleBudget":${c.triangleBudget},"glbSizeLimitBytes":${c.glbSizeLimitBytes},` +
    `"generation":{"maxAttempts":${c.generation.maxAttempts}}}`
  );
}

/** SHA-256 hex of the canonical text. */
export function hashConfig(c: ArenaConfig, hasher: Hasher): string {
  return hasher.sha256Hex(printConfig(c));
}
