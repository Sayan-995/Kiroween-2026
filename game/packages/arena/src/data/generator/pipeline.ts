import type { ArenaConfig } from "../../ports/arena-config.js";
import type { ResolvedArena } from "../config/index.js";
import type { HidingArea, Layout, LayoutHeader, Placement } from "../layout/types.js";
import type { ZoneLayoutResult } from "./registries/index.js";
import type { Rng } from "./rng.js";
import type { Seed } from "./types.js";

/** Partial Layout carried from stage to stage. Stages never mutate it, they return a new one. */
export interface PipelineState {
  readonly config: ArenaConfig;
  readonly arena: ResolvedArena;
  readonly seed: Seed;
  readonly zoneLayout?: ZoneLayoutResult;
  readonly header?: LayoutHeader;
  readonly placements: readonly Placement[];
  readonly hidingAreas: readonly HidingArea[];
}

/** One generation step: a pure function of the state and the seeded random source. */
export type Stage = (state: PipelineState, rng: Rng) => PipelineState;

export function createInitialState(config: ArenaConfig, arena: ResolvedArena, seed: Seed): PipelineState {
  return { config, arena, seed, placements: [], hidingAreas: [] };
}

/** Run the stages in order, feeding each the state the previous one returned. */
export function runStages(stages: readonly Stage[], initial: PipelineState, rng: Rng): PipelineState {
  let state = initial;
  for (const stage of stages) state = stage(state, rng);
  return state;
}

/** The Layout of a finished state. Throws when the header stage has not run. */
export function toLayout(state: PipelineState): Layout {
  if (state.header === undefined) throw new Error("pipeline state has no header; run the header stage first");
  return { header: state.header, placements: state.placements, hidingAreas: state.hidingAreas };
}

export function withPlacements(state: PipelineState, added: readonly Placement[]): PipelineState {
  return { ...state, placements: [...state.placements, ...added] };
}
