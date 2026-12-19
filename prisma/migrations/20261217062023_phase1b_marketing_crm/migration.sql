-- CreateEnum
CREATE TYPE "CampaignPlatform" AS ENUM ('FACEBOOK', 'INSTAGRAM', 'FACEBOOK_INSTAGRAM', 'GOOGLE', 'WEBSITE', 'OTHER');

-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'LIVE', 'PAUSED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SpendAllocation" AS ENUM ('UNALLOCATED', 'EQUAL', 'PERCENT');

-- CreateEnum
CREATE TYPE "SpendSource" AS ENUM ('MANUAL', 'IMPORT', 'SYNC');

-- CreateEnum
CREATE TYPE "LeadSource" AS ENUM ('FACEBOOK', 'INSTAGRAM', 'GOOGLE', 'WEBSITE', 'WHATSAPP', 'PHONE_INBOUND', 'WALK_IN', 'REFERRAL', 'DEVELOPER', 'PROPERTY_PORTAL', 'LEGACY_IMPORT', 'OTHER');

-- CreateEnum
CREATE TYPE "LeadStatus" AS ENUM ('NEW', 'CALLING_PENDING', 'CONNECTED', 'QUALIFIED', 'OPTIONS_SHARED', 'FOLLOW_UP', 'SITE_VISIT_SCHEDULED', 'SITE_VISIT_COMPLETED', 'NEGOTIATION', 'BOOKED', 'DROPPED', 'NOT_INTERESTED', 'RNR', 'INVALID');

-- CreateEnum
CREATE TYPE "LeadPriority" AS ENUM ('HOT', 'WARM', 'COLD');

-- CreateEnum
CREATE TYPE "PurchaseTimeline" AS ENUM ('IMMEDIATE', 'WITHIN_3_MONTHS', 'WITHIN_6_MONTHS', 'WITHIN_12_MONTHS', 'EXPLORING');

-- CreateEnum
CREATE TYPE "PurchasePurpose" AS ENUM ('SELF_USE', 'INVESTMENT', 'BOTH');

-- CreateEnum
CREATE TYPE "ActivityType" AS ENUM ('LEAD_CREATED', 'CALL_OUTBOUND', 'CALL_INBOUND', 'WHATSAPP_SENT', 'WHATSAPP_RECEIVED', 'EMAIL', 'MEETING', 'NOTE', 'PROJECT_SHARED', 'BROCHURE_SENT', 'PRICE_SHARED', 'NEGOTIATION', 'STATUS_CHANGE', 'ASSIGNMENT', 'LEGACY_NOTE');

-- CreateEnum
CREATE TYPE "CallOutcome" AS ENUM ('CONNECTED', 'NO_ANSWER', 'BUSY', 'SWITCHED_OFF', 'NOT_REACHABLE', 'WRONG_NUMBER', 'CALL_BACK_LATER');

-- CreateEnum
CREATE TYPE "ActivitySource" AS ENUM ('USER', 'SYSTEM', 'LEGACY_IMPORT');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('PREVIEW', 'COMMITTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DuplicateStatus" AS ENUM ('OPEN', 'NOT_DUPLICATE', 'CONFIRMED_DUPLICATE');

-- CreateTable
CREATE TABLE "Campaign" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "platform" "CampaignPlatform" NOT NULL,
    "placement" TEXT,
    "objective" TEXT,
    "externalId" TEXT,
    "ownerId" TEXT,
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "approvedBudget" DECIMAL(14,2),
    "allocatedBudget" DECIMAL(14,2),
    "allocationMethod" "SpendAllocation" NOT NULL DEFAULT 'UNALLOCATED',
    "notes" TEXT,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,

    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignProject" (
    "campaignId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "allocationPct" DECIMAL(5,2),

    CONSTRAINT "CampaignProject_pkey" PRIMARY KEY ("campaignId","projectId")
);

-- CreateTable
CREATE TABLE "CampaignSpend" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "spendDate" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "impressions" INTEGER,
    "reach" INTEGER,
    "clicks" INTEGER,
    "source" "SpendSource" NOT NULL DEFAULT 'MANUAL',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "recordedById" TEXT,

    CONSTRAINT "CampaignSpend_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "altMobile" TEXT,
    "email" TEXT,
    "city" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lead" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "source" "LeadSource" NOT NULL,
    "campaignId" TEXT,
    "developerId" TEXT,
    "projectId" TEXT,
    "propertyType" "PropertyType",
    "budgetMin" DECIMAL(14,2),
    "budgetMax" DECIMAL(14,2),
    "preferredArea" TEXT,
    "preferredCity" TEXT,
    "bhk" INTEGER,
    "plotSize" TEXT,
    "facing" TEXT,
    "purpose" "PurchasePurpose",
    "timeline" "PurchaseTimeline",
    "preferences" TEXT,
    "assigneeId" TEXT,
    "assignedAt" TIMESTAMP(3),
    "priority" "LeadPriority",
    "status" "LeadStatus" NOT NULL DEFAULT 'NEW',
    "statusChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closeReason" TEXT,
    "lastActivityAt" TIMESTAMP(3),
    "contactedAt" TIMESTAMP(3),
    "qualifiedAt" TIMESTAMP(3),
    "visitScheduledAt" TIMESTAMP(3),
    "visitedAt" TIMESTAMP(3),
    "bookedAt" TIMESTAMP(3),
    "importBatchId" TEXT,
    "legacyData" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadAssignment" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "fromUserId" TEXT,
    "toUserId" TEXT,
    "byId" TEXT,
    "note" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadActivity" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "type" "ActivityType" NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "callOutcome" "CallOutcome",
    "body" TEXT,
    "projectId" TEXT,
    "customerResponse" TEXT,
    "templateName" TEXT,
    "statusFrom" "LeadStatus",
    "statusTo" "LeadStatus",
    "source" "ActivitySource" NOT NULL DEFAULT 'USER',
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "sheetName" TEXT NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'PREVIEW',
    "totalRows" INTEGER NOT NULL,
    "validRows" INTEGER NOT NULL,
    "errorRows" INTEGER NOT NULL,
    "rows" JSONB NOT NULL,
    "result" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "committedAt" TIMESTAMP(3),
    "createdById" TEXT,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DuplicateCandidate" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "otherLeadId" TEXT,
    "customerId" TEXT,
    "reason" TEXT NOT NULL,
    "status" "DuplicateStatus" NOT NULL DEFAULT 'OPEN',
    "importBatchId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "resolutionNote" TEXT,

    CONSTRAINT "DuplicateCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Campaign_code_key" ON "Campaign"("code");

-- CreateIndex
CREATE INDEX "Campaign_status_idx" ON "Campaign"("status");

-- CreateIndex
CREATE INDEX "Campaign_startDate_idx" ON "Campaign"("startDate");

-- CreateIndex
CREATE INDEX "CampaignProject_projectId_idx" ON "CampaignProject"("projectId");

-- CreateIndex
CREATE INDEX "CampaignSpend_campaignId_spendDate_idx" ON "CampaignSpend"("campaignId", "spendDate");

-- CreateIndex
CREATE INDEX "CampaignSpend_spendDate_idx" ON "CampaignSpend"("spendDate");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_code_key" ON "Customer"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_mobile_key" ON "Customer"("mobile");

-- CreateIndex
CREATE INDEX "Customer_email_idx" ON "Customer"("email");

-- CreateIndex
CREATE INDEX "Customer_name_idx" ON "Customer"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Lead_code_key" ON "Lead"("code");

-- CreateIndex
CREATE INDEX "Lead_customerId_idx" ON "Lead"("customerId");

-- CreateIndex
CREATE INDEX "Lead_status_idx" ON "Lead"("status");

-- CreateIndex
CREATE INDEX "Lead_assigneeId_status_idx" ON "Lead"("assigneeId", "status");

-- CreateIndex
CREATE INDEX "Lead_campaignId_idx" ON "Lead"("campaignId");

-- CreateIndex
CREATE INDEX "Lead_projectId_idx" ON "Lead"("projectId");

-- CreateIndex
CREATE INDEX "Lead_receivedAt_idx" ON "Lead"("receivedAt");

-- CreateIndex
CREATE INDEX "Lead_source_idx" ON "Lead"("source");

-- CreateIndex
CREATE INDEX "LeadAssignment_leadId_at_idx" ON "LeadAssignment"("leadId", "at");

-- CreateIndex
CREATE INDEX "LeadActivity_leadId_occurredAt_idx" ON "LeadActivity"("leadId", "occurredAt");

-- CreateIndex
CREATE INDEX "LeadActivity_authorId_occurredAt_idx" ON "LeadActivity"("authorId", "occurredAt");

-- CreateIndex
CREATE INDEX "LeadActivity_type_occurredAt_idx" ON "LeadActivity"("type", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "ImportBatch_code_key" ON "ImportBatch"("code");

-- CreateIndex
CREATE INDEX "DuplicateCandidate_status_idx" ON "DuplicateCandidate"("status");

-- CreateIndex
CREATE INDEX "DuplicateCandidate_leadId_idx" ON "DuplicateCandidate"("leadId");

-- AddForeignKey
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignProject" ADD CONSTRAINT "CampaignProject_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignProject" ADD CONSTRAINT "CampaignProject_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignSpend" ADD CONSTRAINT "CampaignSpend_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignSpend" ADD CONSTRAINT "CampaignSpend_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_developerId_fkey" FOREIGN KEY ("developerId") REFERENCES "Developer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadAssignment" ADD CONSTRAINT "LeadAssignment_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadAssignment" ADD CONSTRAINT "LeadAssignment_fromUserId_fkey" FOREIGN KEY ("fromUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadAssignment" ADD CONSTRAINT "LeadAssignment_toUserId_fkey" FOREIGN KEY ("toUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadAssignment" ADD CONSTRAINT "LeadAssignment_byId_fkey" FOREIGN KEY ("byId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadActivity" ADD CONSTRAINT "LeadActivity_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadActivity" ADD CONSTRAINT "LeadActivity_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadActivity" ADD CONSTRAINT "LeadActivity_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DuplicateCandidate" ADD CONSTRAINT "DuplicateCandidate_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DuplicateCandidate" ADD CONSTRAINT "DuplicateCandidate_otherLeadId_fkey" FOREIGN KEY ("otherLeadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DuplicateCandidate" ADD CONSTRAINT "DuplicateCandidate_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DuplicateCandidate" ADD CONSTRAINT "DuplicateCandidate_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DuplicateCandidate" ADD CONSTRAINT "DuplicateCandidate_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ───────────── Phase 1B data rules enforced by PostgreSQL ─────────────

-- Campaigns
ALTER TABLE "Campaign" ADD CONSTRAINT campaign_dates_ck CHECK ("endDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "Campaign" ADD CONSTRAINT campaign_budget_ck CHECK (
  ("approvedBudget" IS NULL OR "approvedBudget" >= 0) AND ("allocatedBudget" IS NULL OR "allocatedBudget" >= 0)
  AND ("approvedBudget" IS NULL OR "allocatedBudget" IS NULL OR "allocatedBudget" <= "approvedBudget"));
ALTER TABLE "CampaignProject" ADD CONSTRAINT campaign_project_pct_ck CHECK ("allocationPct" IS NULL OR ("allocationPct" > 0 AND "allocationPct" <= 100));

-- Spend: non-negative; one manual/import row and one synced row per campaign per day (no double counting).
ALTER TABLE "CampaignSpend" ADD CONSTRAINT campaign_spend_values_ck CHECK (
  "amount" >= 0 AND ("impressions" IS NULL OR "impressions" >= 0) AND ("reach" IS NULL OR "reach" >= 0) AND ("clicks" IS NULL OR "clicks" >= 0));
CREATE UNIQUE INDEX campaign_spend_entered_day_uq ON "CampaignSpend" ("campaignId", "spendDate") WHERE "source" <> 'SYNC';
CREATE UNIQUE INDEX campaign_spend_synced_day_uq ON "CampaignSpend" ("campaignId", "spendDate") WHERE "source" = 'SYNC';

-- Customers & leads
ALTER TABLE "Customer" ADD CONSTRAINT customer_mobile_ck CHECK ("mobile" ~ '^\+[0-9]{10,15}$');
ALTER TABLE "Lead" ADD CONSTRAINT lead_budget_ck CHECK (
  ("budgetMin" IS NULL OR "budgetMin" >= 0) AND ("budgetMax" IS NULL OR "budgetMax" >= 0)
  AND ("budgetMin" IS NULL OR "budgetMax" IS NULL OR "budgetMax" >= "budgetMin"));
ALTER TABLE "Lead" ADD CONSTRAINT lead_bhk_ck CHECK ("bhk" IS NULL OR ("bhk" >= 0 AND "bhk" <= 20));
ALTER TABLE "Lead" ADD CONSTRAINT lead_assigned_ck CHECK ("assigneeId" IS NULL OR "assignedAt" IS NOT NULL);


-- History tables are append-only.
CREATE TRIGGER lead_activity_append_only BEFORE UPDATE OR DELETE ON "LeadActivity"
  FOR EACH ROW EXECUTE FUNCTION bbit_block_mutation();
CREATE TRIGGER lead_assignment_append_only BEFORE UPDATE OR DELETE ON "LeadAssignment"
  FOR EACH ROW EXECUTE FUNCTION bbit_block_mutation();

-- Leads are never deleted (mark INVALID instead); customers are never deleted.
CREATE OR REPLACE FUNCTION bbit_block_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% rows cannot be deleted (append-only history)', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER lead_no_delete BEFORE DELETE ON "Lead" FOR EACH ROW EXECUTE FUNCTION bbit_block_delete();
CREATE TRIGGER customer_no_delete BEFORE DELETE ON "Customer" FOR EACH ROW EXECUTE FUNCTION bbit_block_delete();
