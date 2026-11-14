import type { PoiId, ZoneId } from './ids.js';
import type { Cm3, RuleInt } from './numbers.js';

export interface PointOfInterest {
  readonly id: PoiId;
  readonly at: Cm3;
  readonly elevated?: boolean;
}

export interface Zone {
  readonly id: ZoneId;
  readonly name: string;
  readonly polygon: readonly (readonly [RuleInt, RuleInt])[];
  readonly points: readonly PointOfInterest[];
}

export interface ZoneConfig {
  readonly formatVersion: 1;
  readonly zones: readonly Zone[];
}

export interface ZoneQueries {
  readonly zoneAt: (x: RuleInt, z: RuleInt) => ZoneId | null;
  readonly zoneName: (id: ZoneId) => string;
}
