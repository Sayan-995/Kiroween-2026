import type { Command, DomainEvent, InputFrame, LogStore, MatchConfig, PlayerState, PoseSample, Rejection, Result, RuleInt, ZoneConfig } from '@game2/contracts';
import { err, ok } from '@game2/contracts';
import { cmFromMetres, createExpeditionEngine, createMemoryLogStore, mradFromRadians, sha256Bytes } from '@game2/expedition';
import type { ExpeditionEngine } from '@game2/expedition';
import type { WeaponEvent } from '@game2/sim';
import type { PresentationRegistry } from './presentation.js';

export interface RandomValues {
  getRandomValues(values: Uint32Array): void;
}

export interface MatchBridge {
  readonly engine: ExpeditionEngine;
  submit(command: Command): void;
  step(player: PlayerState, input: InputFrame, weaponEvents: readonly WeaponEvent[]): Promise<void>;
}

export interface MatchBridgeDependencies {
  readonly zoneConfig: ZoneConfig;
  readonly zoneConfigBytes: Uint8Array;
  readonly search: string;
  readonly random: RandomValues;
  readonly presentation: PresentationRegistry;
  readonly onTick: (tick: RuleInt, stateHash: string | null, events: readonly DomainEvent[]) => void;
  readonly onRejection: (rejection: Rejection) => void;
  readonly log?: LogStore;
}

function ruleInt(value: number): RuleInt {
  return value as RuleInt;
}

/** Converts float client state at the rules boundary. */
export function poseFromClientState(player: PlayerState, input: InputFrame): PoseSample {
  return {
    member: 'p1' as PoseSample['member'],
    feet: {
      x: cmFromMetres(player.position.x),
      y: cmFromMetres(player.position.y),
      z: cmFromMetres(player.position.z),
    },
    yaw: mradFromRadians(input.yaw),
    grounded: player.grounded,
    speedCmPerS: cmFromMetres(Math.hypot(player.velocity.x, player.velocity.z)),
    sprint: input.sprint,
    slowWalk: false,
  };
}

/** Uses the first four SHA-256 bytes of a supplied seed, or a browser-provided random uint32. */
export function seedFromSearch(search: string, random: RandomValues): RuleInt {
  const text = new URLSearchParams(search).get('seed');
  if (text !== null) return ruleInt(Number.parseInt(sha256Bytes(new TextEncoder().encode(text)).slice(0, 8), 16));
  const values = new Uint32Array(1);
  random.getRandomValues(values);
  return ruleInt(values[0] ?? 0);
}

function weaponCommand(event: WeaponEvent): Command {
  return {
    type: 'core/weapon-action',
    actor: 'p1' as Command['actor'],
    payload: { action: event },
  };
}

/** Creates the single per-page match and forwards only immutable tick output to presentation. */
export async function createMatchBridge(deps: MatchBridgeDependencies): Promise<Result<MatchBridge, { readonly message: string }>> {
  const config: MatchConfig = {
    seed: seedFromSearch(deps.search, deps.random),
    partySize: ruleInt(1),
    party: [{ id: 'p1' as MatchConfig['party'][number]['id'], kind: 'human', role: 'unassigned' }],
    modules: [],
    zoneConfigVersion: deps.zoneConfig.formatVersion as RuleInt,
  };
  const created = await createExpeditionEngine({
    matchConfig: config,
    zoneConfig: deps.zoneConfig,
    zoneConfigBytes: deps.zoneConfigBytes,
    modules: [],
    log: deps.log ?? createMemoryLogStore(),
  });
  if (!created.ok) return err({ message: created.error.message });
  const engine = created.value;

  const submit = (command: Command): void => {
    const rejection = engine.submit(command);
    if (rejection !== null) deps.onRejection(rejection);
  };

  return ok({
    engine,
    submit,
    async step(player: PlayerState, input: InputFrame, weaponEvents: readonly WeaponEvent[]): Promise<void> {
      for (const event of weaponEvents) submit(weaponCommand(event));
      const result = await engine.tick([poseFromClientState(player, input)]);
      deps.presentation.present(result.record.events);
      deps.onTick(result.record.tick, result.record.tick % 60 === 0 ? engine.stateHash() : null, result.record.events);
      for (const rejection of result.rejections) deps.onRejection(rejection);
    },
  });
}
