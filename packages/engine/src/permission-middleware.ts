import { ErrorCodes } from "@syncengine/contracts";
import type {
  Middleware,
  MiddlewareContext,
  Next,
  Outcome,
  Role,
  SignedAction,
} from "@syncengine/contracts";

/** Matches every action type when listed for a role, and any role when used as a role key. */
export const ANY_ACTION = "*";

/**
 * Maps each role to the action types it may perform. A role entry of `"*"` as a
 * list member allows every action type. The key `"*"` supplies the allowed types
 * for roles that have no entry of their own.
 */
export type Permissions = Readonly<Record<Role, readonly string[]>>;

const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/**
 * Pure policy lookup: is `role` allowed to perform `actionType`? Unknown roles are
 * denied unless the `"*"` fallback entry permits the action.
 */
export function isAllowed(permissions: Permissions, role: Role, actionType: string): boolean {
  const allowed = has(permissions, role)
    ? permissions[role]
    : has(permissions, ANY_ACTION)
      ? permissions[ANY_ACTION]
      : undefined;
  if (allowed === undefined) return false;
  return allowed.includes(ANY_ACTION) || allowed.includes(actionType);
}

/**
 * Rejects actions whose type the caller's role may not perform. The policy is injected
 * and treated as read-only, so one instance can serve every room. Rejections are
 * returned to the caller and never reach the log.
 */
export class PermissionCheck implements Middleware {
  private readonly permissions: Permissions;

  constructor(permissions: Permissions) {
    this.permissions = permissions;
  }

  async handle(env: SignedAction, ctx: MiddlewareContext, next: Next): Promise<Outcome> {
    const type = env.action.type;
    if (!isAllowed(this.permissions, ctx.role, type)) {
      return {
        ok: false,
        code: ErrorCodes.FORBIDDEN,
        message: `role ${ctx.role} may not perform ${type}`,
        details: { role: ctx.role, type },
      };
    }
    return next();
  }
}
