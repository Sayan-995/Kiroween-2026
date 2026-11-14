import type { Command, Rejection } from './command.js';
import type { DomainEvent } from './event.js';
import type { EntityId, ModuleId } from './ids.js';
import type { MatchConfig } from './match-config.js';
import type { RuleInt } from './numbers.js';
import type { RuleRng } from './rng.js';

export interface CoreState {
  readonly tick: RuleInt;
  readonly nextEntity: RuleInt;
  readonly party: readonly { readonly id: string; readonly kind: 'human' | 'ai'; readonly role: string }[];
  readonly poses: Readonly<Record<string, unknown>>;
  readonly zoneOf: Readonly<Record<string, string | null>>;
  readonly rng: Readonly<Record<string, string>>;
}

export interface InitContext {
  readonly matchConfig: MatchConfig;
}

export interface ModuleContext<S> {
  readonly tick: RuleInt;
  readonly self: Readonly<S>;
  readonly core: Readonly<CoreState>;
  readonly read: <T>(moduleId: ModuleId) => Readonly<T>;
  readonly rng: RuleRng;
  readonly newEntityId: () => EntityId;
  readonly config: Readonly<unknown>;
}

export type Validator<S> = (context: ModuleContext<S>, command: Command) => Rejection | null;
export type CommandHandler<S> = {
  readonly validate: Validator<S>;
  readonly toEvents: (context: ModuleContext<S>, command: Command) => readonly DomainEvent[];
};
export type Reducer<S> = (state: S, event: DomainEvent) => S;
export interface TickSystem<S> {
  readonly name: string;
  readonly order: RuleInt;
  readonly period?: RuleInt;
  readonly phase?: RuleInt;
  readonly run: (context: ModuleContext<S>) => readonly DomainEvent[];
}
export interface Observer<S> {
  readonly on: readonly `${string}/${string}`[];
  readonly run: (context: ModuleContext<S>, event: DomainEvent) => readonly DomainEvent[];
}
export interface ExpeditionModule<S> {
  readonly id: ModuleId;
  readonly version: RuleInt;
  readonly dependsOn: readonly ModuleId[];
  initialState(context: InitContext): S;
  readonly commands: Readonly<Record<string, CommandHandler<S>>>;
  readonly reducers: Readonly<Record<string, Reducer<S>>>;
  readonly systems: readonly TickSystem<S>[];
  readonly observers: readonly Observer<S>[];
  readonly queries?: unknown;
}
