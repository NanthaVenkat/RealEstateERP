import { z } from "zod";

/** Empty string → null; otherwise trimmed. */
export const optStr = (max = 500) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : typeof v === "string" ? v.trim() : v ?? null), z.string().max(max).nullable());
export const reqStr = (label: string, max = 200) => z.string({ error: `${label} is required.` }).trim().min(1, `${label} is required.`).max(max);

export const mobile = z
  .string({ error: "Mobile number is required." })
  .transform((s) => s.replace(/[\s\-()]/g, ""))
  .refine((s) => /^(\+91)?[6-9]\d{9}$/.test(s) || /^\+\d{10,15}$/.test(s), "Enter a valid mobile number (10-digit Indian or +country code).");

export const optEmail = z.preprocess((v) => (v == null || (typeof v === "string" && v.trim() === "") ? null : typeof v === "string" ? v.trim().toLowerCase() : v), z.string().email("Enter a valid email.").nullable());

export const optDate = z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.date({ error: "Enter a valid date." }).nullable());
export const reqDate = (label: string) => z.preprocess((v) => (v === "" ? undefined : v), z.coerce.date({ error: `${label} is required.` }));

export const optMoney = z.preprocess(
  (v) => (v === "" || v == null ? null : typeof v === "string" ? v.replace(/[,₹\s]/g, "") : v),
  z.coerce.number({ error: "Enter a valid amount." }).nonnegative("Amount cannot be negative.").max(1e12).nullable(),
);
export const optNum = (label = "Value") => z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number({ error: `${label} must be a number.` }).nullable());
export const optInt = (label = "Value") => z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number({ error: `${label} must be a number.` }).int(`${label} must be a whole number.`).nullable());
export const optId = z.preprocess((v) => (v === "" || v == null ? null : v), z.string().nullable());

/** FormData → plain object (multi-value keys become arrays). */
export function formToObject(fd: FormData, arrays: string[] = []) {
  const o: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) {
    if (k.startsWith("$ACTION")) continue;
    if (v instanceof File) continue;
    if (arrays.includes(k)) ((o[k] as unknown[]) ??= []).push(v);
    else o[k] = v;
  }
  for (const a of arrays) o[a] ??= [];
  return o;
}

/** Zod error → { field: message } + first message. */
export function zodErrors(e: z.ZodError) {
  const fieldErrors: Record<string, string> = {};
  for (const i of e.issues) {
    const k = String(i.path[0] ?? "_");
    fieldErrors[k] ??= i.message;
  }
  return { error: "Please correct the highlighted fields.", fieldErrors };
}
