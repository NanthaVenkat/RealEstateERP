"use server";
import { revalidatePath } from "next/cache";
import { markNotificationsRead } from "@/lib/services/notifications";
import { toActionError, type ActionState } from "@/lib/errors";

export async function markReadAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ids = fd.getAll("id").map(String).filter(Boolean);
  try { await markNotificationsRead(fd.get("all") === "1" ? "all" : ids); } catch (e) { return toActionError(e); }
  revalidatePath("/", "layout");
  return { ok: true };
}
