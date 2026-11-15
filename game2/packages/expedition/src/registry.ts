import type { ExpeditionModule, ModuleId, Result } from '@game2/contracts';
import { err, isRuleInt, ok } from '@game2/contracts';

export interface RegistryError {
  readonly code: 'INVALID_MODULE' | 'DUPLICATE_MODULE' | 'MISSING_DEPENDENCY' | 'DEPENDENCY_CYCLE' | 'DUPLICATE_EVENT' | 'DUPLICATE_COMMAND' | 'INVALID_COMMAND' | 'INVALID_EVENT';
  readonly message: string;
}

export interface ModuleRegistry {
  readonly modules: readonly ExpeditionModule<unknown>[];
  readonly byId: ReadonlyMap<ModuleId, ExpeditionModule<unknown>>;
}

export function buildModuleGraph(modules: readonly ExpeditionModule<unknown>[]): Result<ModuleRegistry, RegistryError> {
  const byId = new Map<ModuleId, ExpeditionModule<unknown>>();
  const events = new Map<string, ModuleId>();
  const commands = new Map<string, ModuleId>();
  for (const module of modules) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(module.id)) return err({ code: 'INVALID_MODULE', message: `Invalid module id: ${module.id}` });
    if (!isRuleInt(module.version) || module.version < 1) return err({ code: 'INVALID_MODULE', message: `Invalid module version for ${module.id}` });
    const dependencies = new Set<string>();
    for (const dependency of module.dependsOn) {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(dependency)) return err({ code: 'INVALID_MODULE', message: `Invalid dependency ${dependency} for ${module.id}` });
      if (dependencies.has(dependency)) return err({ code: 'INVALID_MODULE', message: `Duplicate dependency ${dependency} for ${module.id}` });
      dependencies.add(dependency);
    }
    if (byId.has(module.id)) return err({ code: 'DUPLICATE_MODULE', message: `Duplicate module id: ${module.id}` });
    byId.set(module.id, module);
    for (const name of Object.keys(module.commands)) {
      const type = `${module.id}/${name}`;
      if (name.length === 0 || name.includes('/')) return err({ code: 'INVALID_COMMAND', message: `Invalid command ${type}` });
      if (commands.has(type)) return err({ code: 'DUPLICATE_COMMAND', message: `Duplicate command ${type}` });
      commands.set(type, module.id);
    }
    for (const name of Object.keys(module.reducers)) {
      const type = `${module.id}/${name}`;
      if (name.length === 0 || name.includes('/')) return err({ code: 'INVALID_EVENT', message: `Invalid event ${type}` });
      const existing = events.get(type);
      if (existing !== undefined) return err({ code: 'DUPLICATE_EVENT', message: `Duplicate event ${type} declared by ${existing} and ${module.id}` });
      events.set(type, module.id);
    }
  }
  for (const module of modules) {
    for (const dependency of module.dependsOn) {
      if (!byId.has(dependency)) return err({ code: 'MISSING_DEPENDENCY', message: `Module ${module.id} depends on missing module ${dependency}` });
    }
  }
  const remaining = new Map<ModuleId, number>();
  const dependents = new Map<ModuleId, ModuleId[]>();
  for (const module of modules) {
    remaining.set(module.id, module.dependsOn.length);
    for (const dependency of module.dependsOn) {
      const list = dependents.get(dependency) ?? [];
      list.push(module.id);
      dependents.set(dependency, list);
    }
  }
  const ready = [...modules.filter((module) => (remaining.get(module.id) ?? 0) === 0)].sort((a, b) => a.id.localeCompare(b.id));
  const ordered: ExpeditionModule<unknown>[] = [];
  while (ready.length > 0) {
    const current = ready.shift();
    if (current === undefined) break;
    ordered.push(current);
    for (const dependent of dependents.get(current.id) ?? []) {
      const count = (remaining.get(dependent) ?? 0) - 1;
      remaining.set(dependent, count);
      if (count === 0) {
        const module = byId.get(dependent);
        if (module !== undefined) {
          ready.push(module);
          ready.sort((left, right) => left.id.localeCompare(right.id));
        }
      }
    }
  }
  if (ordered.length !== modules.length) {
    const cycle = modules.filter((module) => !ordered.includes(module)).map((module) => module.id).join(', ');
    return err({ code: 'DEPENDENCY_CYCLE', message: `Module dependency cycle: ${cycle}` });
  }
  return ok({ modules: ordered, byId });
}
