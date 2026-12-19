import "server-only";
import { z } from "zod";
import type { CommissionRuleStatus, CommissionTrigger, CommissionType, Prisma, PropertyType } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission } from "../auth";
import { audit } from "../audit";
import { nextCode } from "../codes";
import { AppError, NotFoundError } from "../errors";
import { fmtDate } from "../format";
import { optDate, optInt, optStr, reqDate } from "../validation/common";

export const COMMISSION_TYPES: CommissionType[] = ["PERCENTAGE", "FIXED"];
export const TRIGGERS: CommissionTrigger[] = ["BOOKING", "AGREEMENT", "REGISTRATION", "PAYMENT_MILESTONE", "OTHER"];
export const RULE_STATUSES: CommissionRuleStatus[] = ["ACTIVE", "SUPERSEDED", "ENDED"];
const PROPERTY_TYPES: PropertyType[] = ["PLOT", "APARTMENT", "VILLA"];

const DAY = 86400_000;
const dateOnly = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

const termsSchema = z
  .object({
    commissionType: z.enum(COMMISSION_TYPES as [CommissionType, ...CommissionType[]], { error: "Choose a commission type." }),
    rate: z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number({ error: "Enter a valid percentage." }).nullable()),
    fixedAmount: z.preprocess((v) => (v === "" || v == null ? null : typeof v === "string" ? v.replace(/[,₹\s]/g, "") : v), z.coerce.number({ error: "Enter a valid amount." }).nullable()),
    applicableCategory: optStr(200),
    trigger: z.enum(TRIGGERS as [CommissionTrigger, ...CommissionTrigger[]], { error: "Choose a commission trigger." }),
    triggerNotes: optStr(1000),
    paymentTerms: optStr(2000),
    paymentDueDays: optInt("Due days").refine((v) => v == null || (v >= 0 && v <= 365), "Due days must be between 0 and 365."),
    effectiveFrom: reqDate("Effective start date"),
    effectiveTo: optDate,
    notes: optStr(2000),
  })
  .superRefine((d, ctx) => {
    if (d.commissionType === "PERCENTAGE") {
      if (d.rate == null || d.rate <= 0 || d.rate > 100) ctx.addIssue({ code: "custom", path: ["rate"], message: "Enter a percentage greater than 0 and at most 100." });
    } else if (d.fixedAmount == null || d.fixedAmount <= 0) ctx.addIssue({ code: "custom", path: ["fixedAmount"], message: "Enter a fixed amount greater than 0." });
    if (d.effectiveTo && d.effectiveTo < d.effectiveFrom) ctx.addIssue({ code: "custom", path: ["effectiveTo"], message: "End date must be on or after the start date." });
  })
  .transform((d) => ({ ...d, rate: d.commissionType === "PERCENTAGE" ? d.rate : null, fixedAmount: d.commissionType === "FIXED" ? d.fixedAmount : null }));

export const ruleSchema = termsSchema.and(
  z.object({
    projectId: z.string({ error: "Choose a project." }).min(1, "Choose a project."),
    applicablePropertyType: z.preprocess((v) => (v === "" ? null : v), z.enum(PROPERTY_TYPES as [PropertyType, ...PropertyType[]]).nullable()),
  }),
);
export const revisionSchema = termsSchema.and(z.object({ revisionReason: z.string({ error: "Give a reason for the revision." }).trim().min(5, "Give a reason for the revision (at least 5 characters).").max(1000) }));

export type RuleFilters = { project?: string; developer?: string; status?: string; type?: string; trigger?: string };

export async function listRules(f: RuleFilters & { skip: number; take: number }) {
  await requirePermission("commission", "view");
  const where: Prisma.CommissionRuleWhereInput = {};
  if (f.project) where.projectId = f.project;
  if (f.developer) where.project = { developerId: f.developer };
  if (f.status && RULE_STATUSES.includes(f.status as CommissionRuleStatus)) where.status = f.status as CommissionRuleStatus;
  if (f.type && COMMISSION_TYPES.includes(f.type as CommissionType)) where.commissionType = f.type as CommissionType;
  if (f.trigger && TRIGGERS.includes(f.trigger as CommissionTrigger)) where.trigger = f.trigger as CommissionTrigger;
  const [rows, total] = await Promise.all([
    prisma.commissionRule.findMany({
      where,
      include: { project: { select: { id: true, name: true, code: true, developer: { select: { id: true, companyName: true } } } } },
      orderBy: [{ project: { name: "asc" } }, { applicablePropertyType: "asc" }, { effectiveFrom: "desc" }],
      skip: f.skip,
      take: f.take,
    }),
    prisma.commissionRule.count({ where }),
  ]);
  return { rows, total };
}

/** Active projects that have no rule covering today. */
export async function projectsWithoutActiveRule() {
  const today = dateOnly(new Date());
  return prisma.project.findMany({
    where: {
      isArchived: false,
      commissionRules: { none: { effectiveFrom: { lte: today }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }] } },
    },
    select: { id: true, name: true, code: true },
    orderBy: { name: "asc" },
  });
}

export async function getRule(id: string) {
  await requirePermission("commission", "view");
  const r = await prisma.commissionRule.findUnique({
    where: { id },
    include: {
      project: { select: { id: true, name: true, code: true, developer: { select: { id: true, companyName: true } } } },
      createdBy: { select: { name: true } },
      supersedes: { select: { id: true, code: true, version: true } },
      supersededBy: { select: { id: true, code: true, version: true } },
      documents: { where: { isArchived: false }, orderBy: { uploadedAt: "desc" }, include: { uploadedBy: { select: { name: true } } } },
    },
  });
  if (!r) throw new NotFoundError("Commission rule");
  const history = await prisma.commissionRule.findMany({
    where: { projectId: r.projectId, applicablePropertyType: r.applicablePropertyType },
    orderBy: { effectiveFrom: "desc" },
    include: { createdBy: { select: { name: true } } },
  });
  return { ...r, history };
}

export async function createRule(input: z.infer<typeof ruleSchema>) {
  const actor = await requirePermission("commission", "create");
  const project = await prisma.project.findUnique({ where: { id: input.projectId } });
  if (!project || project.isArchived) throw new AppError("Choose an active project.", 400, { projectId: "Choose an active project." });
  return prisma.$transaction(async (tx) => {
    const code = await nextCode(tx, "commission");
    const r = await tx.commissionRule.create({ data: { ...input, code, version: 1, status: "ACTIVE", createdById: actor.id } });
    await audit(tx, actor, { action: "CREATE", entity: "CommissionRule", entityId: r.id, summary: `Created commission rule ${code} for ${project.code} ${project.name}`, after: r });
    return r;
  });
}

/**
 * Revise terms: the current rule is closed the day before the new effective date and marked SUPERSEDED;
 * a new version is inserted. Previous terms are never modified (enforced by DB trigger too).
 */
export async function reviseRule(id: string, input: z.infer<typeof revisionSchema>) {
  const actor = await requirePermission("commission", "edit");
  return prisma.$transaction(async (tx) => {
    const old = await tx.commissionRule.findUnique({ where: { id } });
    if (!old) throw new NotFoundError("Commission rule");
    if (old.status !== "ACTIVE") throw new AppError("Only the active rule can be revised.");
    const from = dateOnly(input.effectiveFrom);
    if (from <= old.effectiveFrom)
      throw new AppError(`The revised terms must start after ${fmtDate(old.effectiveFrom, true)} (the current rule's start date).`, 400, { effectiveFrom: "Must be after the current rule's start date." });
    if (old.effectiveTo && from > new Date(old.effectiveTo.getTime() + DAY))
      throw new AppError("The current rule has already ended before this date. Create a new rule instead.", 400, { effectiveFrom: "After current rule's end." });
    const closeOn = new Date(from.getTime() - DAY);
    await tx.commissionRule.update({ where: { id }, data: { status: "SUPERSEDED", effectiveTo: closeOn } });
    const code = await nextCode(tx, "commission");
    const { revisionReason, ...terms } = input;
    const r = await tx.commissionRule.create({
      data: {
        ...terms, code, projectId: old.projectId, applicablePropertyType: old.applicablePropertyType,
        version: old.version + 1, supersedesId: old.id, revisionReason, status: "ACTIVE", createdById: actor.id,
      },
    });
    await audit(tx, actor, {
      action: "REVISE", entity: "CommissionRule", entityId: r.id,
      summary: `Revised ${old.code} (v${old.version}) → ${code} (v${r.version}) from ${fmtDate(from, true)}: ${revisionReason}`,
      before: { id: old.id, rate: old.rate, fixedAmount: old.fixedAmount, trigger: old.trigger, effectiveTo: old.effectiveTo },
      after: { id: r.id, rate: r.rate, fixedAmount: r.fixedAmount, trigger: r.trigger, effectiveFrom: r.effectiveFrom },
    });
    return r;
  });
}

export async function endRule(id: string, endDate: Date, reason: string) {
  const actor = await requirePermission("commission", "edit");
  if (!reason.trim()) throw new AppError("Give a reason for ending this rule.");
  return prisma.$transaction(async (tx) => {
    const r = await tx.commissionRule.findUnique({ where: { id } });
    if (!r) throw new NotFoundError("Commission rule");
    if (r.status !== "ACTIVE") throw new AppError("Only an active rule can be ended.");
    const end = dateOnly(endDate);
    if (end < r.effectiveFrom) throw new AppError("End date cannot be before the rule's start date.");
    if (r.effectiveTo && end > r.effectiveTo) throw new AppError("End date cannot extend the agreed period. Revise the rule instead.");
    await tx.commissionRule.update({ where: { id }, data: { status: "ENDED", effectiveTo: end } });
    await audit(tx, actor, { action: "END", entity: "CommissionRule", entityId: id, summary: `Ended ${r.code} on ${fmtDate(end, true)}: ${reason.trim()}`, before: { status: r.status, effectiveTo: r.effectiveTo }, after: { status: "ENDED", effectiveTo: end } });
  });
}

/**
 * The rule that applies to a unit of `propertyType` in `projectId` on `onDate` (e.g. a booking date).
 * A rule for the specific unit type wins over an "all units" rule. Superseded/ended rules still apply to dates inside their period.
 */
export async function resolveRule(projectId: string, propertyType: PropertyType, onDate: Date, db: Prisma.TransactionClient = prisma) {
  const d = dateOnly(onDate);
  const rules = await db.commissionRule.findMany({
    where: {
      projectId,
      OR: [{ applicablePropertyType: propertyType }, { applicablePropertyType: null }],
      effectiveFrom: { lte: d },
      AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gte: d } }] }],
    },
  });
  return rules.find((r) => r.applicablePropertyType === propertyType) ?? rules.find((r) => r.applicablePropertyType === null) ?? null;
}

/** Expected commission for a sale value under a rule. */
export function expectedCommission(rule: { commissionType: CommissionType; rate: Prisma.Decimal | null; fixedAmount: Prisma.Decimal | null }, saleValue: number) {
  return rule.commissionType === "PERCENTAGE" ? Math.round(saleValue * Number(rule.rate) ) / 100 : Number(rule.fixedAmount);
}
