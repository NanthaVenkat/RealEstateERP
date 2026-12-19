import "server-only";
import { prisma } from "../db";
import { SOURCE_LABEL } from "../lead-vocab";
import type { ReportFilters } from "./registry";

/** Display names for the ids in a filter set (for export headers and the on-screen summary). */
export async function filterNames(f: ReportFilters) {
  const names: Record<string, string> = {};
  const [d, p, c, u, k] = await Promise.all([
    f.developer ? prisma.developer.findUnique({ where: { id: f.developer }, select: { companyName: true } }) : null,
    f.project ? prisma.project.findUnique({ where: { id: f.project }, select: { name: true } }) : null,
    f.campaign ? prisma.campaign.findUnique({ where: { id: f.campaign }, select: { name: true } }) : null,
    f.owner ? prisma.user.findUnique({ where: { id: f.owner }, select: { name: true } }) : null,
    f.category ? prisma.expenseCategory.findUnique({ where: { id: f.category }, select: { name: true } }) : null,
  ]);
  if (d && f.developer) names[f.developer] = d.companyName;
  if (p && f.project) names[f.project] = p.name;
  if (c && f.campaign) names[f.campaign] = c.name;
  if (u && f.owner) names[f.owner] = u.name;
  if (k && f.category) names[f.category] = k.name;
  if (f.source && f.source in SOURCE_LABEL) names[f.source] = SOURCE_LABEL[f.source as keyof typeof SOURCE_LABEL];
  const status: Record<string, string> = { active: "Confirmed + registered", INITIATED: "Awaiting confirmation", CONFIRMED: "Confirmed", REGISTERED: "Registered", CANCELLED: "Cancelled", all: "All bookings" };
  if (f.status && status[f.status]) names[f.status] = status[f.status];
  return names;
}
