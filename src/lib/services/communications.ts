import "server-only";
import { z } from "zod";
import type { ActivityType, MessageOutcome, Prisma, TemplateCategory } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission } from "../auth";
import { audit, diff } from "../audit";
import { AppError, NotFoundError } from "../errors";
import { fmtDateTime } from "../format";
import { resolveRange } from "../date-range";
import {
  COMMUNICATION_TYPES, MESSAGE_OUTCOMES, MESSAGE_OUTCOME_LABEL, TEMPLATE_CATEGORIES, TEMPLATE_PLACEHOLDERS, renderTemplate, unknownPlaceholders, type TemplateVars,
} from "../lead-vocab";
import { checkbox, nextFollowUpShape, nextPlan, refineNext } from "../validation/crm";
import { assertActiveUser, completePendingFollowUpTx, createFollowUpTx } from "./crm-core";

/**
 * Manual WhatsApp: an approved template library, and a log of messages sent by hand (wa.me link or the user's phone).
 * No WhatsApp API is called; each send is recorded on the customer's timeline with the template and outcome.
 */

export const templateSchema = z
  .object({
    name: z.string({ error: "Template name is required." }).trim().min(1, "Template name is required.").max(100),
    category: z.enum(TEMPLATE_CATEGORIES as [TemplateCategory, ...TemplateCategory[]], { error: "Choose a category." }),
    language: z.string({ error: "Language is required." }).trim().min(1, "Language is required.").max(40),
    body: z.string({ error: "Message body is required." }).trim().min(1, "Message body is required.").max(4096, "WhatsApp messages are limited to 4,096 characters."),
    isActive: checkbox,
  })
  .superRefine((d, ctx) => {
    const bad = unknownPlaceholders(d.body);
    if (bad.length) ctx.addIssue({ code: "custom", path: ["body"], message: `Unknown placeholder(s): ${bad.map((b) => `{{${b}}}`).join(", ")}. Use ${TEMPLATE_PLACEHOLDERS.map((p) => `{{${p}}}`).join(", ")}.` });
  });
export type TemplateInput = z.infer<typeof templateSchema>;

export async function listTemplates(opts: { activeOnly?: boolean } = {}) {
  await requirePermission("followups", "view");
  return prisma.whatsAppTemplate.findMany({
    where: opts.activeOnly ? { isActive: true } : {},
    orderBy: [{ isActive: "desc" }, { category: "asc" }, { name: "asc" }],
    include: { createdBy: { select: { name: true } }, updatedBy: { select: { name: true } }, _count: { select: { activities: true } } },
  });
}

export async function getTemplate(id: string) {
  await requirePermission("followups", "view");
  const t = await prisma.whatsAppTemplate.findUnique({ where: { id } });
  if (!t) throw new NotFoundError("Template");
  return t;
}

export async function createTemplate(input: TemplateInput) {
  const actor = await requirePermission("followups", "create");
  return prisma.$transaction(async (tx) => {
    const t = await tx.whatsAppTemplate.create({ data: { ...input, createdById: actor.id, updatedById: actor.id } });
    await audit(tx, actor, { action: "CREATE", entity: "WhatsAppTemplate", entityId: t.id, summary: `WhatsApp template "${t.name}" created`, after: input });
    return t;
  });
}

/** Editing keeps history intact: messages already sent store the text that was actually sent. */
export async function updateTemplate(id: string, input: TemplateInput) {
  const actor = await requirePermission("followups", "edit");
  return prisma.$transaction(async (tx) => {
    const before = await tx.whatsAppTemplate.findUnique({ where: { id } });
    if (!before) throw new NotFoundError("Template");
    const t = await tx.whatsAppTemplate.update({ where: { id }, data: { ...input, updatedById: actor.id } });
    const d = diff(before, input);
    if (d) await audit(tx, actor, { action: "UPDATE", entity: "WhatsAppTemplate", entityId: id, summary: `WhatsApp template "${t.name}" updated`, ...d });
    return t;
  });
}

export const sendSchema = z
  .object({
    templateId: z.string({ error: "Choose a template." }).min(1, "Choose a template."),
    projectId: z.preprocess((v) => (v === "" || v == null ? null : v), z.string().nullable()),
    message: z.string({ error: "The message is empty." }).trim().min(1, "The message is empty.").max(4096),
    outcome: z.enum(MESSAGE_OUTCOMES as [MessageOutcome, ...MessageOutcome[]], { error: "Choose the outcome." }),
    note: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : null), z.string().max(1000).nullable()),
    completeFollowUp: checkbox,
    ...nextFollowUpShape,
  })
  .superRefine((d, ctx) => {
    refineNext(d, ctx);
    if (/\{\{\s*[a-z_]+\s*\}\}/i.test(d.message)) ctx.addIssue({ code: "custom", path: ["message"], message: "Fill in the remaining {{placeholders}} before sending." });
  });

/** Values for a lead's template placeholders. */
export async function templateVars(leadId: string, actorName: string, projectId?: string | null): Promise<TemplateVars> {
  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
    include: {
      customer: { select: { name: true } },
      project: { select: { id: true, name: true, locality: true, city: true, developer: { select: { companyName: true, displayName: true } } } },
      followUps: { where: { status: "PENDING" }, select: { dueAt: true }, take: 1 },
      siteVisits: { where: { status: "SCHEDULED" }, orderBy: { scheduledAt: "asc" }, select: { scheduledAt: true, projectId: true }, take: 5 },
    },
  });
  if (!lead) throw new NotFoundError("Lead");
  const project = projectId && projectId !== lead.projectId
    ? await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true, locality: true, city: true, developer: { select: { companyName: true, displayName: true } } } })
    : lead.project;
  const visit = lead.siteVisits.find((v) => !project || v.projectId === project.id) ?? lead.siteVisits[0];
  return {
    customer_name: lead.customer.name.split(" ")[0] || lead.customer.name,
    agent_name: actorName,
    ...(project ? { project_name: project.name, project_location: `${project.locality}, ${project.city}`, developer_name: project.developer.displayName || project.developer.companyName } : {}),
    ...(visit ? { visit_date: fmtDateTime(visit.scheduledAt) } : {}),
    ...(lead.followUps[0] ? { follow_up_date: fmtDateTime(lead.followUps[0].dueAt) } : {}),
  };
}

export { renderTemplate };

/** Record a WhatsApp message sent by hand from a template, with its outcome. */
export async function recordWhatsApp(leadId: string, input: z.infer<typeof sendSchema>) {
  const actor = await requirePermission("leads", "edit");
  await assertActiveUser(input.nextAssigneeId, "nextAssigneeId");
  const t = await prisma.whatsAppTemplate.findUnique({ where: { id: input.templateId } });
  if (!t) throw new NotFoundError("Template");
  if (!t.isActive) throw new AppError(`Template "${t.name}" is inactive. Choose an active template.`, 400, { templateId: "Inactive template." });
  if (input.projectId && !(await prisma.project.findUnique({ where: { id: input.projectId }, select: { id: true } }))) throw new AppError("Project not found.", 400, { projectId: "Not found." });
  const plan = nextPlan(input);
  return prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({ where: { id: leadId } });
    if (!lead) throw new NotFoundError("Lead");
    const now = new Date();
    const a = await tx.leadActivity.create({
      data: {
        leadId, type: "WHATSAPP_SENT", occurredAt: now, templateId: t.id, templateName: t.name, messageOutcome: input.outcome, projectId: input.projectId,
        body: input.message, customerResponse: input.note, authorId: actor.id,
      },
    });
    if (!lead.lastActivityAt || now > lead.lastActivityAt) await tx.lead.update({ where: { id: leadId }, data: { lastActivityAt: now } });
    await audit(tx, actor, { action: "ACTIVITY", entity: "Lead", entityId: leadId, summary: `${lead.code}: WhatsApp "${t.name}" — ${MESSAGE_OUTCOME_LABEL[input.outcome]}` });
    const pending = await tx.followUp.findFirst({ where: { leadId, status: "PENDING" }, select: { code: true } });
    if (plan && pending && !input.completeFollowUp) throw new AppError(`${pending.code} is still pending. Tick "completes the pending follow-up" or postpone it instead.`, 409, { nextDueAt: "A follow-up is already pending." });
    if (input.completeFollowUp && pending && input.outcome !== "FAILED") await completePendingFollowUpTx(tx, actor, lead, `WhatsApp "${t.name}" sent`, now);
    if (plan) {
      const fresh = await tx.lead.findUniqueOrThrow({ where: { id: leadId } });
      await createFollowUpTx(tx, actor, fresh, { ...plan, assigneeId: plan.assigneeId ?? fresh.assigneeId });
    }
    return a;
  });
}

// ───────────────────────── Communication log ─────────────────────────

export type CommFilters = { type?: string; author?: string; q?: string; preset?: string; from?: string; to?: string; template?: string };

export function commWhere(f: CommFilters, meId: string): Prisma.LeadActivityWhereInput {
  const and: Prisma.LeadActivityWhereInput[] = [
    { type: { in: f.type && (COMMUNICATION_TYPES as string[]).includes(f.type) ? [f.type as ActivityType] : COMMUNICATION_TYPES } },
  ];
  if (f.author === "me") and.push({ authorId: meId });
  else if (f.author) and.push({ authorId: f.author });
  if (f.template) and.push({ templateId: f.template });
  const r = resolveRange(f.preset ?? "last30", f.from, f.to);
  if (r.from || r.to) and.push({ occurredAt: { ...(r.from ? { gte: r.from } : {}), ...(r.to ? { lt: r.to } : {}) } });
  const q = f.q?.trim();
  if (q) {
    const digits = q.replace(/\D/g, "");
    and.push({
      OR: [
        { body: { contains: q, mode: "insensitive" } },
        { templateName: { contains: q, mode: "insensitive" } },
        { lead: { code: { contains: q, mode: "insensitive" } } },
        { lead: { customer: { name: { contains: q, mode: "insensitive" } } } },
        ...(digits.length >= 4 ? [{ lead: { customer: { mobile: { contains: digits } } } }] : []),
      ],
    });
  }
  return { AND: and };
}

export async function listCommunications(f: CommFilters & { skip: number; take: number }) {
  const actor = await requirePermission("followups", "view");
  const where = commWhere(f, actor.id);
  const [rows, total, byType] = await Promise.all([
    prisma.leadActivity.findMany({
      where, skip: f.skip, take: f.take, orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
      include: { author: { select: { name: true } }, project: { select: { id: true, name: true } }, lead: { select: { id: true, code: true, customer: { select: { id: true, name: true } } } } },
    }),
    prisma.leadActivity.count({ where }),
    prisma.leadActivity.groupBy({ by: ["type"], where, _count: true }),
  ]);
  return { rows, total, byType: Object.fromEntries(byType.map((g) => [g.type, g._count])) as Record<string, number> };
}
