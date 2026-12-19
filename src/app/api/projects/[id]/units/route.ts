import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { humanize } from "@/lib/format";

/** Units of a project for the site-visit unit picker (withdrawn units excluded). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission("siteVisits", "view");
    const { id } = await params;
    const units = await prisma.unit.findMany({
      where: { projectId: id, status: { not: "WITHDRAWN" } },
      orderBy: { unitNumber: "asc" },
      take: 2000,
      select: { id: true, unitNumber: true, status: true, bhk: true, propertyType: true },
    });
    return NextResponse.json(
      units.map((u) => ({ id: u.id, unitNumber: u.unitNumber, label: `${u.unitNumber}${u.bhk != null && u.propertyType !== "PLOT" ? ` · ${u.bhk} BHK` : ""} · ${humanize(u.status)}` })),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    const status = e instanceof AppError ? e.status : 500;
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status });
  }
}
