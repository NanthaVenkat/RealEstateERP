export class AppError extends Error {
  constructor(message: string, public status = 400, public fieldErrors?: Record<string, string>) {
    super(message);
  }
}
export class ForbiddenError extends AppError {
  constructor(message = "You do not have permission to perform this action.") {
    super(message, 403);
  }
}
export class NotFoundError extends AppError {
  constructor(what = "Record") {
    super(`${what} not found.`, 404);
  }
}

export type ActionState = {
  ok?: boolean;
  message?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
  redirectTo?: string;
};

/** Translate known Prisma / DB errors into user-facing messages. */
export function toActionError(e: unknown): ActionState {
  if (e instanceof AppError) return { error: e.message, fieldErrors: e.fieldErrors };
  const err = e as { code?: string; meta?: { target?: string[] | string }; message?: string };
  if (err?.code === "P2002") {
    const target = Array.isArray(err.meta?.target) ? err.meta?.target.join(", ") : err.meta?.target;
    return { error: `A record with the same ${target ?? "value"} already exists.` };
  }
  if (err?.code === "P2003") return { error: "This record is linked to other records and cannot be changed that way." };
  const msg = err?.message ?? "";
  if (msg.includes("commission_no_overlap"))
    return { error: "An active commission rule already covers this project, unit type and period. Revise the existing rule instead." };
  if (msg.includes("append-only") || msg.includes("immutable"))
    return { error: "Historical records cannot be modified." };
  if (msg.includes("_ck")) return { error: "The values entered break a data rule (check dates, amounts and required fields)." };
  console.error(e);
  return { error: "Something went wrong. Please try again or contact the administrator." };
}
