import "server-only";
import type { Prisma } from "@prisma/client";
import type { Tx } from "./db";
import { clientIp, type SessionUser } from "./auth";

type AuditInput = {
  action: string;
  entity: string;
  entityId?: string | null;
  summary: string;
  before?: unknown;
  after?: unknown;
};

const SECRET_KEYS = new Set(["passwordHash", "password", "tokenHash"]);

function clean(v: unknown): Prisma.InputJsonValue | undefined {
  if (v == null) return undefined;
  return JSON.parse(
    JSON.stringify(v, (k, val) => (SECRET_KEYS.has(k) ? "[redacted]" : typeof val === "bigint" ? val.toString() : val)),
  );
}

/** Decimal → number, Date → ISO, undefined → null, so DB values compare equal to parsed form values. */
function norm(v: unknown): unknown {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object" && v !== null && "toNumber" in v && typeof (v as { toNumber: unknown }).toNumber === "function")
    return (v as { toNumber(): number }).toNumber();
  return v;
}

/** Compute only the fields that changed, for compact before/after diffs. */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>) {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const k of Object.keys(after)) {
    const x = norm(before[k]);
    const y = norm(after[k as keyof T]);
    if (JSON.stringify(x) !== JSON.stringify(y)) {
      b[k] = x;
      a[k] = y;
    }
  }
  return { before: b, after: a, changed: Object.keys(a) };
}

/** Write an audit entry inside the same transaction as the change. */
export async function audit(tx: Tx, actor: SessionUser | null, input: AuditInput) {
  await tx.auditLog.create({
    data: {
      actorId: actor?.id ?? null,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId ?? null,
      summary: input.summary,
      before: clean(input.before),
      after: clean(input.after),
      ip: await clientIp().catch(() => null),
    },
  });
}
