import { ErrorCodes } from "@syncengine/contracts";
import type {
  ActionSpec,
  Middleware,
  MiddlewareContext,
  Next,
  Outcome,
  Rejection,
  SignedAction,
} from "@syncengine/contracts";

/** Action specs keyed by action type, as declared by the application definition. */
export type ActionSpecs = Readonly<Record<string, Pick<ActionSpec, "schema">>>;

function reject(message: string, field: string): Rejection {
  return { ok: false, code: ErrorCodes.INVALID_SHAPE, message, details: { field } };
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isNonEmptyString = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** Returns a rejection for the first envelope problem, or undefined when well formed. */
function checkEnvelope(env: unknown): Rejection | undefined {
  if (!isRecord(env)) return reject("envelope must be an object", "envelope");
  const { action, signature, publicKey } = env;
  if (!isRecord(action)) return reject("action must be an object", "action");
  if (!isNonEmptyString(action.type)) return reject("type must be a non-empty string", "type");
  if (!isNonEmptyString(action.actionId)) {
    return reject("actionId must be a non-empty string", "actionId");
  }
  if (!isNonEmptyString(action.actor)) return reject("actor must be a non-empty string", "actor");
  if (!Number.isSafeInteger(action.baseSeq) || (action.baseSeq as number) < 0) {
    return reject("baseSeq must be a non-negative safe integer", "baseSeq");
  }
  if (signature !== undefined && typeof signature !== "string") {
    return reject("signature must be a string", "signature");
  }
  if (publicKey !== undefined && typeof publicKey !== "string") {
    return reject("publicKey must be a string", "publicKey");
  }
  return undefined;
}

/**
 * Rejects actions whose envelope or payload does not match the application's declared
 * shape. Stateless, so one instance can serve every room. Rejections are returned to
 * the caller and never reach the log.
 */
export class ShapeValidation implements Middleware {
  private readonly specs: ActionSpecs;

  constructor(specs: ActionSpecs) {
    this.specs = specs;
  }

  async handle(env: SignedAction, _ctx: MiddlewareContext, next: Next): Promise<Outcome> {
    const bad = checkEnvelope(env);
    if (bad !== undefined) return bad;

    const { type, payload } = env.action;
    if (!Object.prototype.hasOwnProperty.call(this.specs, type)) {
      return reject(`unknown action type: ${type}`, "type");
    }
    const spec = this.specs[type] as Pick<ActionSpec, "schema">;

    let result;
    try {
      result = spec.schema.safeParse(payload);
    } catch {
      return reject("payload schema check failed", "payload");
    }
    if (!result.success) return reject(result.message, "payload");

    return next();
  }
}
