-- CreateEnum
CREATE TYPE "PolicyCategory" AS ENUM ('HR', 'SALES', 'MARKETING', 'FINANCE', 'OPERATIONS', 'COMPLIANCE', 'DATA_PROTECTION', 'IT_SECURITY', 'OTHER');

-- CreateEnum
CREATE TYPE "PolicyVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'SUPERSEDED', 'WITHDRAWN', 'DISCARDED');

-- AlterEnum
ALTER TYPE "DocumentKind" ADD VALUE 'POLICY';

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "expiryDate" DATE,
ADD COLUMN     "policyVersionId" TEXT,
ADD COLUMN     "reference" TEXT,
ADD COLUMN     "registerUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "registerUpdatedById" TEXT,
ADD COLUMN     "title" TEXT;

-- CreateTable
CREATE TABLE "Policy" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" "PolicyCategory" NOT NULL,
    "description" TEXT,
    "ownerId" TEXT,
    "reviewIntervalMonths" INTEGER,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,

    CONSTRAINT "Policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PolicyVersion" (
    "id" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "PolicyVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "body" TEXT NOT NULL,
    "changeNote" TEXT,
    "effectiveFrom" DATE,
    "reviewDue" DATE,
    "publishedAt" TIMESTAMP(3),
    "publishedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "closeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,

    CONSTRAINT "PolicyVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Policy_code_key" ON "Policy"("code");

-- CreateIndex
CREATE INDEX "PolicyVersion_status_idx" ON "PolicyVersion"("status");

-- CreateIndex
CREATE UNIQUE INDEX "PolicyVersion_policyId_version_key" ON "PolicyVersion"("policyId", "version");

-- CreateIndex
CREATE INDEX "Document_policyVersionId_idx" ON "Document"("policyVersionId");

-- CreateIndex
CREATE INDEX "Document_expiryDate_idx" ON "Document"("expiryDate");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "PolicyVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_registerUpdatedById_fkey" FOREIGN KEY ("registerUpdatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Policy" ADD CONSTRAINT "Policy_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Policy" ADD CONSTRAINT "Policy_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "Policy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ───────── Final phase rules enforced by the database ─────────

-- At most one published and one draft version per policy.
CREATE UNIQUE INDEX "policy_one_published" ON "PolicyVersion" ("policyId") WHERE "status" = 'PUBLISHED';
CREATE UNIQUE INDEX "policy_one_draft" ON "PolicyVersion" ("policyId") WHERE "status" = 'DRAFT';

ALTER TABLE "PolicyVersion" ADD CONSTRAINT "policy_version_positive_ck" CHECK ("version" >= 1);
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "policy_version_body_ck" CHECK (length(btrim("body")) > 0);
-- Anything that was ever published carries who/when and its effective date; a draft never does.
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "policy_version_published_ck" CHECK (
  ("status" IN ('PUBLISHED','SUPERSEDED','WITHDRAWN')) = ("publishedAt" IS NOT NULL AND "publishedById" IS NOT NULL AND "effectiveFrom" IS NOT NULL)
  OR ("status" = 'DISCARDED' AND "publishedAt" IS NULL)
);
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "policy_version_closed_ck" CHECK (("status" IN ('SUPERSEDED','WITHDRAWN','DISCARDED')) = ("closedAt" IS NOT NULL));
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "policy_version_reason_ck" CHECK ("status" NOT IN ('WITHDRAWN','DISCARDED') OR length(btrim(coalesce("closeReason", ''))) > 0);
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "policy_version_review_ck" CHECK ("reviewDue" IS NULL OR "effectiveFrom" IS NULL OR "reviewDue" >= "effectiveFrom");
ALTER TABLE "Policy" ADD CONSTRAINT "policy_review_interval_ck" CHECK ("reviewIntervalMonths" IS NULL OR "reviewIntervalMonths" BETWEEN 1 AND 60);
ALTER TABLE "Document" ADD CONSTRAINT "document_policy_kind_ck" CHECK (("kind"::text = 'POLICY') = ("policyVersionId" IS NOT NULL));

-- Policies and versions are never deleted. Once a version leaves DRAFT its wording, number and dates are fixed;
-- only PUBLISHED → SUPERSEDED / WITHDRAWN moves are allowed, and a published version's review date may be updated.
CREATE OR REPLACE FUNCTION bbit_policy_version_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION '% rows cannot be deleted', TG_TABLE_NAME;
  END IF;
  IF TG_TABLE_NAME = 'Policy' THEN
    RETURN NEW;
  END IF;
  IF OLD."status" <> 'DRAFT' THEN
    IF NEW."body" IS DISTINCT FROM OLD."body" OR NEW."version" IS DISTINCT FROM OLD."version" OR NEW."policyId" IS DISTINCT FROM OLD."policyId"
       OR NEW."effectiveFrom" IS DISTINCT FROM OLD."effectiveFrom" OR NEW."changeNote" IS DISTINCT FROM OLD."changeNote"
       OR NEW."publishedAt" IS DISTINCT FROM OLD."publishedAt" OR NEW."publishedById" IS DISTINCT FROM OLD."publishedById" THEN
      RAISE EXCEPTION 'A published policy version cannot be changed; create a new version instead';
    END IF;
    IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (OLD."status" = 'PUBLISHED' AND NEW."status" IN ('SUPERSEDED','WITHDRAWN')) THEN
      RAISE EXCEPTION 'Policy version status cannot move from % to %', OLD."status", NEW."status";
    END IF;
    IF NEW."reviewDue" IS DISTINCT FROM OLD."reviewDue" AND OLD."status" <> 'PUBLISHED' THEN
      RAISE EXCEPTION 'Only the published version''s review date can be updated';
    END IF;
  ELSIF NEW."status" NOT IN ('DRAFT','PUBLISHED','DISCARDED') THEN
    RAISE EXCEPTION 'A draft can only be published or discarded';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER policy_no_delete BEFORE DELETE ON "Policy" FOR EACH ROW EXECUTE FUNCTION bbit_policy_version_guard();
CREATE TRIGGER policy_version_guard BEFORE UPDATE OR DELETE ON "PolicyVersion" FOR EACH ROW EXECUTE FUNCTION bbit_policy_version_guard();
