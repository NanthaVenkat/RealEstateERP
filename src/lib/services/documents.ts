import "server-only";
import type { DocumentKind } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission } from "../auth";
import { audit } from "../audit";
import { saveUpload } from "../storage";
import { AppError, NotFoundError } from "../errors";
import type { Module } from "../rbac";

export type DocOwner = {
  developerId?: string; projectId?: string; commissionRuleId?: string; siteVisitId?: string;
  bookingId?: string; invoiceId?: string; receiptId?: string; expenseId?: string; policyVersionId?: string;
};

const ownerOf = (d: { [K in keyof DocOwner]-?: string | null }): DocOwner =>
  Object.fromEntries(Object.entries(d).filter(([, v]) => v != null)) as DocOwner;

export function ownerModule(o: DocOwner): Module {
  if (o.policyVersionId) return "policies";
  if (o.expenseId) return "finance";
  if (o.invoiceId || o.receiptId) return "commission";
  if (o.bookingId) return "bookings";
  if (o.siteVisitId) return "siteVisits";
  if (o.commissionRuleId) return "commission";
  if (o.projectId) return "projects";
  if (o.developerId) return "developers";
  throw new AppError("Document must belong to a record.");
}

export async function uploadDocument(owner: DocOwner, kind: DocumentKind, file: File) {
  const actor = await requirePermission(ownerModule(owner), "edit");
  if ((kind === "POLICY") !== !!owner.policyVersionId) throw new AppError("Policy files are attached to a policy draft.");
  if (owner.policyVersionId) {
    const v = await prisma.policyVersion.findUnique({ where: { id: owner.policyVersionId }, select: { status: true } });
    if (v?.status !== "DRAFT") throw new AppError("Files can only be attached to a draft; a published version is fixed.");
  }
  const stored = await saveUpload(file);
  return prisma.$transaction(async (tx) => {
    const doc = await tx.document.create({ data: { ...stored, kind, ...owner, uploadedById: actor.id } });
    await audit(tx, actor, {
      action: "UPLOAD", entity: "Document", entityId: doc.id,
      summary: `Uploaded ${kind.toLowerCase().replace("_", " ")} "${doc.fileName}"`, after: { ...owner, kind, fileName: doc.fileName },
    });
    return doc;
  });
}

const ownerFields = (doc: Record<string, unknown>) => ({
  developerId: doc.developerId, projectId: doc.projectId, commissionRuleId: doc.commissionRuleId, siteVisitId: doc.siteVisitId,
  bookingId: doc.bookingId, invoiceId: doc.invoiceId, receiptId: doc.receiptId, expenseId: doc.expenseId, policyVersionId: doc.policyVersionId,
}) as { [K in keyof DocOwner]-?: string | null };

export async function archiveDocument(id: string) {
  const doc = await prisma.document.findUnique({ where: { id }, include: { policyVersion: { select: { status: true } } } });
  if (!doc) throw new NotFoundError("Document");
  const actor = await requirePermission(ownerModule(ownerOf(ownerFields(doc))), "edit");
  if (doc.policyVersion && doc.policyVersion.status !== "DRAFT") throw new AppError("Files of a published policy version cannot be removed.");
  await prisma.$transaction(async (tx) => {
    await tx.document.update({ where: { id }, data: { isArchived: true } });
    await audit(tx, actor, { action: "ARCHIVE", entity: "Document", entityId: id, summary: `Archived document "${doc.fileName}"` });
  });
  return doc;
}

/** Load a document for download after checking view permission on its owning module. */
export async function getDocumentForDownload(id: string) {
  const doc = await prisma.document.findUnique({ where: { id }, include: { policyVersion: { select: { status: true } } } });
  if (!doc) throw new NotFoundError("Document");
  // Unpublished policy drafts are visible only to the people who can edit policies.
  const draft = doc.policyVersion && (doc.policyVersion.status === "DRAFT" || doc.policyVersion.status === "DISCARDED");
  await requirePermission(ownerModule(ownerOf(ownerFields(doc))), draft ? "edit" : "view");
  return doc;
}
