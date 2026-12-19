import "server-only";
import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";
import { AppError } from "./errors";

/**
 * AES-256-GCM encryption for integration credentials. The key is INTEGRATION_SECRET_KEY (32 bytes, base64) and lives
 * only in the server environment. Losing the key means re-entering the credentials; it never exposes them.
 */
function key(): Buffer {
  const raw = process.env.INTEGRATION_SECRET_KEY;
  if (!raw) throw new AppError("INTEGRATION_SECRET_KEY is not set on the server, so credentials cannot be stored. See docs/OPERATIONS.md.", 500);
  const k = Buffer.from(raw, "base64");
  if (k.length !== 32) throw new AppError("INTEGRATION_SECRET_KEY must be 32 bytes, base64-encoded.", 500);
  return k;
}

export function encryptJson(value: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), data.toString("base64")].join(".");
}

export function decryptJson<T>(blob: string | null | undefined): T | null {
  if (!blob) return null;
  const [v, iv, tag, data] = blob.split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new AppError("Stored credentials are unreadable. Enter them again.", 500);
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8")) as T;
  } catch {
    throw new AppError("Stored credentials cannot be decrypted with the current INTEGRATION_SECRET_KEY. Enter them again.", 500);
  }
}

/** "••••1a2b" — enough to recognise a credential without revealing it. */
export const maskSecret = (s: string | null | undefined) => (s ? `••••${s.slice(-4)}` : null);

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
