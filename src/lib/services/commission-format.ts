// Pure helpers usable on server and client.
type RuleLike = { commissionType: string; rate: unknown; fixedAmount: unknown };
export function commissionValue(r: RuleLike) {
  if (r.commissionType === "PERCENTAGE") return `${Number(String(r.rate))}% of sale value`;
  return `₹${new Intl.NumberFormat("en-IN").format(Number(String(r.fixedAmount)))} fixed per unit`;
}
