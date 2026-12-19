import "server-only";
import { z } from "zod";
import type { PolicyCategory, Prisma } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission } from "../auth";
import { audit, diff } from "../audit";
import { nextCode } from "../codes";
import { AppError, NotFoundError } from "../errors";
import { can } from "../rbac";
import { istToday } from "../format";
import { optDate, optId, optStr, reqStr } from "../validation/common";

export const POLICY_CATEGORIES: PolicyCategory[] = ["HR", "SALES", "MARKETING", "FINANCE", "OPERATIONS", "COMPLIANCE", "DATA_PROTECTION", "IT_SECURITY", "OTHER"];
export const CATEGORY_LABEL: Record<PolicyCategory, string> = {
  HR: "HR & people", SALES: "Sales", MARKETING: "Marketing", FINANCE: "Finance", OPERATIONS: "Operations",
  COMPLIANCE: "Compliance & legal", DATA_PROTECTION: "Data protection", IT_SECURITY: "IT & security", OTHER: "Other",
};
const REVIEW_SOON_DAYS = 30;

const optInterval = z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number({ error: "Enter a number of months." }).int("Whole months only.").min(1, "At least 1 month.").max(60, "At most 60 months.").nullable());

export const policySchema = z.object({
  title: reqStr("Title", 200),
  category: z.enum(POLICY_CATEGORIES as [PolicyCategory, ...PolicyCategory[]], { error: "Choose a category." }),
  description: optStr(1000),
  ownerId: optId,
  reviewIntervalMonths: optInterval,
});
export type PolicyInput = z.infer<typeof policySchema>;

const body = z.string({ error: "Write the policy text." }).trim().min(20, "Write the policy text (at least 20 characters).").max(100_000, "The policy text is too long (100,000 characters at most).");
export const newPolicySchema = policySchema.extend({ body });
export const draftSchema = z.object({ body, changeNote: optStr(1000) });
export const publishSchema = z.object({
  effectiveFrom: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.date({ error: "Choose the date it takes effect." })),
  reviewDue: optDate,
});
export const reasonSchema = z.object({ reason: z.string({ error: "Give the reason." }).trim().min(3, "Give the reason.").max(1000) });
export const reviewSchema = z.object({ reviewDue: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.date({ error: "Choose the next review date." })), note: optStr(1000) });

const addMonths = (d: Date, m: number) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + m, d.getUTCDate()));
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

async function assertOwner(id: string | null) {
  if (!id) return;
  const u = await prisma.user.findFirst({ where: { id, isActive: true, isSystem: false } });
  if (!u) throw new AppError("Choose an active user as the owner.", 400, { ownerId: "Not an active user." });
}

// ───────────────────────── Reading ─────────────────────────

export type PolicyView = "inforce" | "drafts" | "review" | "withdrawn" | "archived" | "all";

export async function listPolicies(f: { view?: string; q?: string; category?: string; skip: number; take: number }) {
  const user = await requirePermission("policies", "view");
  const editor = can(user.role, "policies", "edit");
  const soon = new Date(istToday().getTime() + REVIEW_SOON_DAYS * 86_400_000);
  const views: Record<PolicyView, Prisma.PolicyWhereInput> = {
    inforce: { isArchived: false, versions: { some: { status: "PUBLISHED" } } },
    drafts: { isArchived: false, versions: { some: { status: "DRAFT" } } },
    review: { isArchived: false, versions: { some: { status: "PUBLISHED", reviewDue: { lte: soon } } } },
    withdrawn: { isArchived: false, versions: { none: { status: "PUBLISHED" } }, AND: [{ versions: { some: { status: "WITHDRAWN" } } }] },
    archived: { isArchived: true },
    all: {},
  };
  // People who cannot edit never see policies that have not been published yet.
  const visible: Prisma.PolicyWhereInput = editor ? {} : { versions: { some: { status: { in: ["PUBLISHED", "SUPERSEDED", "WITHDRAWN"] } } } };
  const view = (Object.keys(views) as PolicyView[]).includes(f.view as PolicyView) && (editor || f.view !== "drafts") ? (f.view as PolicyView) : "inforce";
  const search: Prisma.PolicyWhereInput = {
    ...(f.q ? { OR: [{ title: { contains: f.q, mode: "insensitive" } }, { code: { contains: f.q, mode: "insensitive" } }, { description: { contains: f.q, mode: "insensitive" } }] } : {}),
    ...(f.category && POLICY_CATEGORIES.includes(f.category as PolicyCategory) ? { category: f.category as PolicyCategory } : {}),
  };
  const where: Prisma.PolicyWhereInput = { AND: [visible, search, views[view]] };
  const [rows, total, counts] = await Promise.all([
    prisma.policy.findMany({
      where, orderBy: [{ title: "asc" }], skip: f.skip, take: f.take,
      include: {
        owner: { select: { name: true } },
        versions: { where: { status: { in: editor ? ["PUBLISHED", "DRAFT", "WITHDRAWN"] : ["PUBLISHED", "WITHDRAWN"] } }, orderBy: { version: "desc" }, select: { id: true, version: true, status: true, effectiveFrom: true, reviewDue: true, publishedAt: true } },
      },
    }),
    prisma.policy.count({ where }),
    Promise.all((Object.keys(views) as PolicyView[]).map(async (k) => [k, await prisma.policy.count({ where: { AND: [visible, search, views[k]] } })] as const)),
  ]);
  return { rows, total, view, editor, counts: Object.fromEntries(counts) as Record<PolicyView, number> };
}

export async function getPolicy(id: string) {
  const user = await requirePermission("policies", "view");
  const editor = can(user.role, "policies", "edit");
  const p = await prisma.policy.findUnique({
    where: { id },
    include: {
      owner: { select: { id: true, name: true } }, createdBy: { select: { name: true } },
      versions: {
        where: editor ? {} : { status: { in: ["PUBLISHED", "SUPERSEDED", "WITHDRAWN"] } },
        orderBy: { version: "desc" },
        include: {
          publishedBy: { select: { name: true } }, closedBy: { select: { name: true } }, createdBy: { select: { name: true } },
          documents: { where: { isArchived: false }, orderBy: { uploadedAt: "asc" }, include: { uploadedBy: { select: { name: true } } } },
        },
      },
    },
  });
  if (!p || !p.versions.length) throw new NotFoundError("Policy");
  return { policy: p, editor, canPublish: can(user.role, "policies", "approve") };
}

export async function policySummary() {
  const user = await requirePermission("policies", "view");
  const today = istToday();
  const soon = new Date(today.getTime() + REVIEW_SOON_DAYS * 86_400_000);
  const [inForce, overdue, dueSoon, drafts] = await Promise.all([
    prisma.policyVersion.count({ where: { status: "PUBLISHED", policy: { isArchived: false } } }),
    prisma.policyVersion.count({ where: { status: "PUBLISHED", policy: { isArchived: false }, reviewDue: { lt: today } } }),
    prisma.policyVersion.count({ where: { status: "PUBLISHED", policy: { isArchived: false }, reviewDue: { gte: today, lte: soon } } }),
    can(user.role, "policies", "edit") ? prisma.policyVersion.count({ where: { status: "DRAFT", policy: { isArchived: false } } }) : Promise.resolve(null),
  ]);
  return { inForce, overdue, dueSoon, drafts, soonDays: REVIEW_SOON_DAYS };
}

// ───────────────────────── Writing ─────────────────────────

/** Create a policy and its first draft (version 1). Nothing is in force until a draft is published. */
export async function createPolicy(input: z.infer<typeof newPolicySchema>) {
  const actor = await requirePermission("policies", "create");
  await assertOwner(input.ownerId);
  return prisma.$transaction(async (tx) => {
    const code = await nextCode(tx, "policy");
    const { body: text, ...meta } = input;
    const p = await tx.policy.create({ data: { ...meta, code, createdById: actor.id, versions: { create: { version: 1, body: text, createdById: actor.id } } } });
    await audit(tx, actor, { action: "CREATE", entity: "Policy", entityId: p.id, summary: `Created policy ${code} "${p.title}" (draft v1)`, after: meta });
    return p;
  });
}

export async function updatePolicy(id: string, input: PolicyInput) {
  const actor = await requirePermission("policies", "edit");
  await assertOwner(input.ownerId);
  return prisma.$transaction(async (tx) => {
    const before = await tx.policy.findUnique({ where: { id } });
    if (!before) throw new NotFoundError("Policy");
    if (before.isArchived) throw new AppError("Restore the policy before changing it.");
    const changes = diff(before as unknown as Record<string, unknown>, input);
    const p = await tx.policy.update({ where: { id }, data: input });
    if (changes) await audit(tx, actor, { action: "UPDATE", entity: "Policy", entityId: id, summary: `Updated policy ${p.code} details`, ...changes });
    return p;
  });
}

/** Start the next version as a draft, copied from the latest published (or last) wording. One draft at a time. */
export async function startNewVersion(policyId: string) {
  const actor = await requirePermission("policies", "edit");
  return prisma.$transaction(async (tx) => {
    const p = await tx.policy.findUnique({ where: { id: policyId }, include: { versions: { orderBy: { version: "desc" } } } });
    if (!p) throw new NotFoundError("Policy");
    if (p.isArchived) throw new AppError("Restore the policy before writing a new version.");
    if (p.versions.some((v) => v.status === "DRAFT")) throw new AppError("This policy already has a draft. Edit or discard it first.");
    const base = p.versions.find((v) => v.status === "PUBLISHED") ?? p.versions.find((v) => v.status !== "DISCARDED") ?? p.versions[0];
    const version = (p.versions[0]?.version ?? 0) + 1;
    const v = await tx.policyVersion.create({ data: { policyId, version, body: base.body, createdById: actor.id } });
    await audit(tx, actor, { action: "POLICY_DRAFT", entity: "Policy", entityId: policyId, summary: `${p.code}: started draft v${version} from v${base.version}` });
    return v;
  });
}

export async function saveDraft(versionId: string, input: z.infer<typeof draftSchema>) {
  const actor = await requirePermission("policies", "edit");
  return prisma.$transaction(async (tx) => {
    const v = await tx.policyVersion.findUnique({ where: { id: versionId }, include: { policy: true } });
    if (!v) throw new NotFoundError("Policy version");
    if (v.status !== "DRAFT") throw new AppError("Only a draft can be edited. Start a new version instead.");
    if (v.policy.isArchived) throw new AppError("Restore the policy before changing it.");
    const u = await tx.policyVersion.update({ where: { id: versionId }, data: { body: input.body, changeNote: input.changeNote } });
    const changed = [v.body !== input.body ? "text" : null, (v.changeNote ?? null) !== (input.changeNote ?? null) ? "change note" : null].filter(Boolean);
    if (changed.length) await audit(tx, actor, { action: "POLICY_DRAFT", entity: "Policy", entityId: v.policyId, summary: `${v.policy.code}: draft v${v.version} edited (${changed.join(", ")})`, before: { changeNote: v.changeNote, length: v.body.length }, after: { changeNote: input.changeNote, length: input.body.length } });
    return u;
  });
}

/**
 * Publish a draft. The previous published version is superseded in the same transaction, so exactly one version is in
 * force. The wording and dates are fixed from here on (database trigger).
 */
export async function publishDraft(versionId: string, input: z.infer<typeof publishSchema>) {
  const actor = await requirePermission("policies", "approve");
  return prisma.$transaction(async (tx) => {
    const v = await tx.policyVersion.findUnique({ where: { id: versionId }, include: { policy: true } });
    if (!v) throw new NotFoundError("Policy version");
    if (v.status !== "DRAFT") throw new AppError("Only a draft can be published.");
    if (v.policy.isArchived) throw new AppError("Restore the policy before publishing.");
    const prior = await tx.policyVersion.findFirst({ where: { policyId: v.policyId, status: { in: ["PUBLISHED", "SUPERSEDED", "WITHDRAWN"] } }, orderBy: { version: "desc" } });
    if (prior && !v.changeNote) throw new AppError("Say what changed from the previous version before publishing.", 400, { changeNote: "Required for a new version." });
    const effectiveFrom = input.effectiveFrom;
    const reviewDue = input.reviewDue ?? (v.policy.reviewIntervalMonths ? addMonths(effectiveFrom, v.policy.reviewIntervalMonths) : null);
    if (reviewDue && reviewDue < effectiveFrom) throw new AppError("The review date must be on or after the effective date.", 400, { reviewDue: "Before the effective date." });
    const current = await tx.policyVersion.findFirst({ where: { policyId: v.policyId, status: "PUBLISHED" } });
    const now = new Date();
    if (current) await tx.policyVersion.update({ where: { id: current.id }, data: { status: "SUPERSEDED", closedAt: now, closedById: actor.id } });
    const u = await tx.policyVersion.update({ where: { id: versionId }, data: { status: "PUBLISHED", effectiveFrom, reviewDue, publishedAt: now, publishedById: actor.id } });
    await audit(tx, actor, {
      action: "POLICY_PUBLISH", entity: "Policy", entityId: v.policyId,
      summary: `${v.policy.code}: v${v.version} published, effective ${ymd(effectiveFrom)}${current ? `; v${current.version} superseded` : ""}${reviewDue ? `; review due ${ymd(reviewDue)}` : ""}`,
      after: { version: v.version, effectiveFrom: ymd(effectiveFrom), reviewDue: ymd(reviewDue), changeNote: v.changeNote },
    });
    return u;
  });
}

export async function discardDraft(versionId: string, reason: string) {
  const actor = await requirePermission("policies", "edit");
  return prisma.$transaction(async (tx) => {
    const v = await tx.policyVersion.findUnique({ where: { id: versionId }, include: { policy: true } });
    if (!v) throw new NotFoundError("Policy version");
    if (v.status !== "DRAFT") throw new AppError("Only a draft can be discarded.");
    const u = await tx.policyVersion.update({ where: { id: versionId }, data: { status: "DISCARDED", closedAt: new Date(), closedById: actor.id, closeReason: reason } });
    await audit(tx, actor, { action: "POLICY_DISCARD", entity: "Policy", entityId: v.policyId, summary: `${v.policy.code}: draft v${v.version} discarded: ${reason}` });
    return u;
  });
}

/** Take a policy out of force (no replacement). The withdrawn version stays readable in the history. */
export async function withdrawPolicy(policyId: string, reason: string) {
  const actor = await requirePermission("policies", "approve");
  return prisma.$transaction(async (tx) => {
    const p = await tx.policy.findUnique({ where: { id: policyId } });
    if (!p) throw new NotFoundError("Policy");
    const cur = await tx.policyVersion.findFirst({ where: { policyId, status: "PUBLISHED" } });
    if (!cur) throw new AppError("This policy has no version in force.");
    await tx.policyVersion.update({ where: { id: cur.id }, data: { status: "WITHDRAWN", closedAt: new Date(), closedById: actor.id, closeReason: reason } });
    await audit(tx, actor, { action: "POLICY_WITHDRAW", entity: "Policy", entityId: policyId, summary: `${p.code}: v${cur.version} withdrawn: ${reason}` });
  });
}

/** Record a review with no change in wording: moves the review date forward on the version in force. */
export async function markReviewed(policyId: string, input: z.infer<typeof reviewSchema>) {
  const actor = await requirePermission("policies", "approve");
  return prisma.$transaction(async (tx) => {
    const p = await tx.policy.findUnique({ where: { id: policyId } });
    if (!p) throw new NotFoundError("Policy");
    const cur = await tx.policyVersion.findFirst({ where: { policyId, status: "PUBLISHED" } });
    if (!cur) throw new AppError("This policy has no version in force.");
    if (input.reviewDue <= istToday()) throw new AppError("The next review date must be in the future.", 400, { reviewDue: "Must be after today." });
    await tx.policyVersion.update({ where: { id: cur.id }, data: { reviewDue: input.reviewDue } });
    await audit(tx, actor, {
      action: "POLICY_REVIEW", entity: "Policy", entityId: policyId,
      summary: `${p.code}: v${cur.version} reviewed with no change; next review ${ymd(input.reviewDue)}${input.note ? ` (${input.note})` : ""}`,
      before: { reviewDue: ymd(cur.reviewDue) }, after: { reviewDue: ymd(input.reviewDue) },
    });
  });
}

export async function setPolicyArchived(policyId: string, archived: boolean) {
  const actor = await requirePermission("policies", "edit");
  return prisma.$transaction(async (tx) => {
    const p = await tx.policy.findUnique({ where: { id: policyId }, include: { versions: { where: { status: { in: ["PUBLISHED", "DRAFT"] } }, select: { status: true } } } });
    if (!p) throw new NotFoundError("Policy");
    if (archived && p.versions.some((v) => v.status === "PUBLISHED")) throw new AppError("Withdraw the version in force before archiving the policy.");
    if (archived && p.versions.some((v) => v.status === "DRAFT")) throw new AppError("Discard the open draft before archiving the policy.");
    await tx.policy.update({ where: { id: policyId }, data: { isArchived: archived } });
    await audit(tx, actor, { action: archived ? "ARCHIVE" : "RESTORE", entity: "Policy", entityId: policyId, summary: `${archived ? "Archived" : "Restored"} policy ${p.code} "${p.title}"` });
  });
}
