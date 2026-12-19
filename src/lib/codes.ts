import type { Tx } from "./db";

const PREFIX = {
  developer: ["DEV", 4], project: ["PRJ", 4], commission: ["CR", 4],
  campaign: ["CMP", 4], customer: ["CUS", 5], lead: ["LD", 5], import: ["IMP", 4],
  followUp: ["FU", 5], siteVisit: ["SV", 5],
  booking: ["BK", 5], invoice: ["CI", 4], receipt: ["RC", 5], expense: ["EX", 5],
  policy: ["POL", 4],
} as const;
type Kind = keyof typeof PREFIX;

const fmt = (kind: Kind, n: number) => `${PREFIX[kind][0]}-${String(n).padStart(PREFIX[kind][1], "0")}`;

/** Allocate the next human-readable code (DEV-0001…) inside the caller's transaction. */
export async function nextCode(tx: Tx, kind: Kind): Promise<string> {
  return (await nextCodes(tx, kind, 1))[0];
}

/** Allocate `n` consecutive codes in one counter update (bulk import). */
export async function nextCodes(tx: Tx, kind: Kind, n: number): Promise<string[]> {
  if (n <= 0) return [];
  const row = await tx.counter.upsert({ where: { name: kind }, create: { name: kind, value: n }, update: { value: { increment: n } } });
  return Array.from({ length: n }, (_, i) => fmt(kind, row.value - n + 1 + i));
}
