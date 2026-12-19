import "server-only";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { AppError } from "./errors";

const ROOT = path.resolve(process.env.STORAGE_DIR ?? "./storage");
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

const ALLOWED: Record<string, string[]> = {
  "application/pdf": ["pdf"],
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/webp": ["webp"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ["xlsx"],
};

/** Magic-byte sniffing so a renamed executable cannot pass as a PDF. */
function sniff(buf: Buffer): string | null {
  if (buf.subarray(0, 4).toString() === "%PDF") return "application/pdf";
  if (buf[0] === 0x89 && buf.subarray(1, 4).toString() === "PNG") return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (buf[0] === 0x50 && buf[1] === 0x4b) return "zip"; // docx/xlsx container
  return null;
}

export async function saveUpload(file: File) {
  if (!file || file.size === 0) throw new AppError("Please choose a file.");
  if (file.size > MAX_UPLOAD_BYTES) throw new AppError("File is larger than 15 MB.");
  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  const declared = Object.entries(ALLOWED).find(([, exts]) => exts.includes(ext))?.[0];
  if (!declared) throw new AppError("Allowed file types: PDF, PNG, JPG, WEBP, DOCX, XLSX.");
  const buf = Buffer.from(await file.arrayBuffer());
  const sniffed = sniff(buf);
  const okSniff = sniffed === declared || (sniffed === "zip" && (ext === "docx" || ext === "xlsx"));
  if (!okSniff) throw new AppError("The file content does not match its extension.");

  const now = new Date();
  const key = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}.${ext}`;
  const full = path.join(ROOT, key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, buf, { mode: 0o600 });
  const safeName = file.name.replace(/[^\w.\- ()]/g, "_").slice(0, 200);
  return { storageKey: key, fileName: safeName, mimeType: declared, sizeBytes: file.size };
}

export async function readStored(key: string) {
  const full = path.resolve(ROOT, key);
  if (!full.startsWith(ROOT + path.sep)) throw new AppError("Invalid file path", 400);
  return readFile(full);
}
