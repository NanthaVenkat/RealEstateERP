-- Every commission rule row (active, superseded or ended) owns a non-overlapping period per project and unit type,
-- so a booking date always resolves to exactly one applicable rule.
ALTER TABLE "CommissionRule" DROP CONSTRAINT "commission_no_overlap_all";
ALTER TABLE "CommissionRule" DROP CONSTRAINT "commission_no_overlap_type";
ALTER TABLE "CommissionRule" ADD CONSTRAINT "commission_no_overlap_all" EXCLUDE USING gist (
  "projectId" WITH =,
  daterange("effectiveFrom", "effectiveTo", '[]') WITH &&
) WHERE ("applicablePropertyType" IS NULL);
ALTER TABLE "CommissionRule" ADD CONSTRAINT "commission_no_overlap_type" EXCLUDE USING gist (
  "projectId" WITH =,
  "applicablePropertyType" WITH =,
  daterange("effectiveFrom", "effectiveTo", '[]') WITH &&
) WHERE ("applicablePropertyType" IS NOT NULL);
