-- Business-rule guards enforced by the database itself.

-- Commission: percentage rules need a rate in (0,100]; fixed rules need a positive amount; never both.
ALTER TABLE "CommissionRule" ADD CONSTRAINT "commission_value_ck" CHECK (
  ("commissionType" = 'PERCENTAGE' AND "rate" IS NOT NULL AND "rate" > 0 AND "rate" <= 100 AND "fixedAmount" IS NULL)
  OR
  ("commissionType" = 'FIXED' AND "fixedAmount" IS NOT NULL AND "fixedAmount" > 0 AND "rate" IS NULL)
);
ALTER TABLE "CommissionRule" ADD CONSTRAINT "commission_dates_ck" CHECK ("effectiveTo" IS NULL OR "effectiveTo" >= "effectiveFrom");

-- Commission: no two ACTIVE rules may overlap in time for the same project and unit type.
CREATE EXTENSION IF NOT EXISTS btree_gist;
-- (a rule for a specific unit type may coexist with an "all types" rule; the specific one wins at resolution)
ALTER TABLE "CommissionRule" ADD CONSTRAINT "commission_no_overlap_all" EXCLUDE USING gist (
  "projectId" WITH =,
  daterange("effectiveFrom", "effectiveTo", '[]') WITH &&
) WHERE ("status" = 'ACTIVE' AND "applicablePropertyType" IS NULL);
ALTER TABLE "CommissionRule" ADD CONSTRAINT "commission_no_overlap_type" EXCLUDE USING gist (
  "projectId" WITH =,
  "applicablePropertyType" WITH =,
  daterange("effectiveFrom", "effectiveTo", '[]') WITH &&
) WHERE ("status" = 'ACTIVE' AND "applicablePropertyType" IS NOT NULL);

-- Projects / developers
ALTER TABLE "Project" ADD CONSTRAINT "project_maps_ck" CHECK (length(trim("mapsUrl")) > 0);
ALTER TABLE "Project" ADD CONSTRAINT "project_units_ck" CHECK ("totalUnits" >= 0);
ALTER TABLE "Project" ADD CONSTRAINT "project_price_ck" CHECK ("priceMin" IS NULL OR "priceMax" IS NULL OR "priceMax" >= "priceMin");
ALTER TABLE "Project" ADD CONSTRAINT "project_dates_ck" CHECK ("launchDate" IS NULL OR "expectedCompletionDate" IS NULL OR "expectedCompletionDate" >= "launchDate");
ALTER TABLE "Developer" ADD CONSTRAINT "developer_agreement_ck" CHECK ("agreementStartDate" IS NULL OR "agreementExpiryDate" IS NULL OR "agreementExpiryDate" >= "agreementStartDate");

-- Units
ALTER TABLE "Unit" ADD CONSTRAINT "unit_price_ck" CHECK ("price" IS NULL OR "price" >= 0);

-- Append-only history tables: block UPDATE and DELETE.
CREATE OR REPLACE FUNCTION bbit_block_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER unit_status_history_append_only BEFORE UPDATE OR DELETE ON "UnitStatusHistory"
  FOR EACH ROW EXECUTE FUNCTION bbit_block_mutation();
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION bbit_block_mutation();
CREATE TRIGGER developer_note_append_only BEFORE UPDATE OR DELETE ON "DeveloperNote"
  FOR EACH ROW EXECUTE FUNCTION bbit_block_mutation();

-- Commission terms are immutable: only status / effectiveTo may change (when a rule is closed or superseded).
CREATE OR REPLACE FUNCTION bbit_commission_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'CommissionRule rows cannot be deleted';
  END IF;
  IF (NEW."projectId", NEW."version", NEW."commissionType", NEW."rate", NEW."fixedAmount", NEW."applicablePropertyType",
      NEW."applicableCategory", NEW."trigger", NEW."triggerNotes", NEW."paymentTerms", NEW."paymentDueDays", NEW."effectiveFrom", NEW."code")
     IS DISTINCT FROM
     (OLD."projectId", OLD."version", OLD."commissionType", OLD."rate", OLD."fixedAmount", OLD."applicablePropertyType",
      OLD."applicableCategory", OLD."trigger", OLD."triggerNotes", OLD."paymentTerms", OLD."paymentDueDays", OLD."effectiveFrom", OLD."code") THEN
    RAISE EXCEPTION 'Commission terms are immutable; create a revision instead';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER commission_rule_immutable BEFORE UPDATE OR DELETE ON "CommissionRule"
  FOR EACH ROW EXECUTE FUNCTION bbit_commission_immutable();
