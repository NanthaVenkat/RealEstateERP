"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { UnitStatus } from "@prisma/client";
import { changeUnitStatus, createSeries, createUnit, seriesSchema, unitEditSchema, unitSchema, updateUnit } from "@/lib/services/inventory";
import { toActionError, type ActionState } from "@/lib/errors";
import { formToObject, zodErrors } from "@/lib/validation/common";

export async function createUnitAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const obj = formToObject(fd);
  const mode = obj.mode;
  try {
    if (mode === "series") {
      const parsed = seriesSchema.safeParse(obj);
      if (!parsed.success) return zodErrors(parsed.error);
      const n = await createSeries(parsed.data);
      revalidatePath("/inventory");
      return { ok: true, message: `${n} units created.` };
    }
    const parsed = unitSchema.safeParse(obj);
    if (!parsed.success) return zodErrors(parsed.error);
    await createUnit(parsed.data);
    revalidatePath("/inventory");
    return { ok: true, message: `Unit ${parsed.data.unitNumber} created. Add the next one.` };
  } catch (e) {
    return toActionError(e);
  }
}

export async function updateUnitAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  const parsed = unitEditSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try {
    await updateUnit(id, parsed.data);
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(`/inventory/${id}`);
  return { ok: true, message: "Unit updated." };
}

export async function changeStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ids = fd.getAll("ids").map(String).filter(Boolean);
  try {
    const n = await changeUnitStatus(ids, String(fd.get("toStatus")) as UnitStatus, String(fd.get("reason") ?? "") || null);
    revalidatePath("/inventory");
    if (ids.length === 1) revalidatePath(`/inventory/${ids[0]}`);
    return { ok: true, message: n === 0 ? "No change — units already had that status." : `${n} unit(s) updated.` };
  } catch (e) {
    return toActionError(e);
  }
}

export async function goToUnit(fd: FormData) {
  redirect(`/inventory/${String(fd.get("id"))}`);
}
