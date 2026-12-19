-- CreateEnum
CREATE TYPE "FollowUpStatus" AS ENUM ('PENDING', 'COMPLETED', 'MISSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "FollowUpChannel" AS ENUM ('CALL', 'WHATSAPP', 'MEETING', 'EMAIL', 'SITE_VISIT', 'OTHER');

-- CreateEnum
CREATE TYPE "SiteVisitStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'RESCHEDULED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "InterestLevel" AS ENUM ('HIGH', 'MEDIUM', 'LOW', 'NOT_INTERESTED');

-- CreateEnum
CREATE TYPE "MatchType" AS ENUM ('EXACT', 'CLOSE', 'NEARBY', 'OTHER');

-- CreateEnum
CREATE TYPE "ShareChannel" AS ENUM ('WHATSAPP', 'CALL', 'EMAIL', 'IN_PERSON');

-- CreateEnum
CREATE TYPE "SuggestionResponse" AS ENUM ('AWAITING', 'INTERESTED', 'NEEDS_INFO', 'VISIT_REQUESTED', 'NOT_INTERESTED');

-- CreateEnum
CREATE TYPE "TemplateCategory" AS ENUM ('GREETING', 'PROJECT_INFO', 'FOLLOW_UP', 'SITE_VISIT', 'DOCUMENTS', 'PAYMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "MessageOutcome" AS ENUM ('SENT', 'DELIVERED', 'READ', 'REPLIED', 'FAILED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ActivityType" ADD VALUE 'FOLLOW_UP_SCHEDULED';
ALTER TYPE "ActivityType" ADD VALUE 'FOLLOW_UP_COMPLETED';
ALTER TYPE "ActivityType" ADD VALUE 'FOLLOW_UP_POSTPONED';
ALTER TYPE "ActivityType" ADD VALUE 'FOLLOW_UP_MISSED';
ALTER TYPE "ActivityType" ADD VALUE 'FOLLOW_UP_CANCELLED';
ALTER TYPE "ActivityType" ADD VALUE 'SITE_VISIT_SCHEDULED';
ALTER TYPE "ActivityType" ADD VALUE 'SITE_VISIT_COMPLETED';
ALTER TYPE "ActivityType" ADD VALUE 'SITE_VISIT_RESCHEDULED';
ALTER TYPE "ActivityType" ADD VALUE 'SITE_VISIT_CANCELLED';
ALTER TYPE "ActivityType" ADD VALUE 'SITE_VISIT_NO_SHOW';
ALTER TYPE "ActivityType" ADD VALUE 'PROJECT_RESPONSE';

-- AlterEnum
ALTER TYPE "DocumentKind" ADD VALUE 'VISIT_EVIDENCE';

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "siteVisitId" TEXT;

-- AlterTable
ALTER TABLE "LeadActivity" ADD COLUMN     "followUpId" TEXT,
ADD COLUMN     "messageOutcome" "MessageOutcome",
ADD COLUMN     "siteVisitId" TEXT,
ADD COLUMN     "templateId" TEXT;

-- CreateTable
CREATE TABLE "FollowUp" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "assigneeId" TEXT,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "channel" "FollowUpChannel" NOT NULL DEFAULT 'CALL',
    "action" TEXT NOT NULL,
    "status" "FollowUpStatus" NOT NULL DEFAULT 'PENDING',
    "postponeCount" INTEGER NOT NULL DEFAULT 0,
    "outcome" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "siteVisitId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,

    CONSTRAINT "FollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteVisit" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "unitId" TEXT,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "coordinatorId" TEXT,
    "status" "SiteVisitStatus" NOT NULL DEFAULT 'SCHEDULED',
    "notes" TEXT,
    "visitedAt" TIMESTAMP(3),
    "feedback" TEXT,
    "objections" TEXT,
    "preferredUnit" TEXT,
    "interestLevel" "InterestLevel",
    "evidenceNote" TEXT,
    "closeReason" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "rescheduledFromId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,

    CONSTRAINT "SiteVisit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectSuggestion" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "matchType" "MatchType" NOT NULL,
    "distanceKm" DOUBLE PRECISION,
    "availableUnits" INTEGER,
    "priceFrom" DECIMAL(14,2),
    "lastVerifiedAt" TIMESTAMP(3),
    "staleConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "channel" "ShareChannel" NOT NULL,
    "shareCount" INTEGER NOT NULL DEFAULT 1,
    "sharedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sharedById" TEXT,
    "response" "SuggestionResponse" NOT NULL DEFAULT 'AWAITING',
    "responseNote" TEXT,
    "respondedAt" TIMESTAMP(3),
    "respondedById" TEXT,

    CONSTRAINT "ProjectSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "TemplateCategory" NOT NULL,
    "language" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,

    CONSTRAINT "WhatsAppTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FollowUp_code_key" ON "FollowUp"("code");

-- CreateIndex
CREATE INDEX "FollowUp_status_dueAt_idx" ON "FollowUp"("status", "dueAt");

-- CreateIndex
CREATE INDEX "FollowUp_assigneeId_status_dueAt_idx" ON "FollowUp"("assigneeId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "FollowUp_leadId_status_idx" ON "FollowUp"("leadId", "status");

-- CreateIndex
CREATE INDEX "FollowUp_siteVisitId_idx" ON "FollowUp"("siteVisitId");

-- CreateIndex
CREATE UNIQUE INDEX "SiteVisit_code_key" ON "SiteVisit"("code");

-- CreateIndex
CREATE UNIQUE INDEX "SiteVisit_rescheduledFromId_key" ON "SiteVisit"("rescheduledFromId");

-- CreateIndex
CREATE INDEX "SiteVisit_status_scheduledAt_idx" ON "SiteVisit"("status", "scheduledAt");

-- CreateIndex
CREATE INDEX "SiteVisit_coordinatorId_scheduledAt_idx" ON "SiteVisit"("coordinatorId", "scheduledAt");

-- CreateIndex
CREATE INDEX "SiteVisit_projectId_scheduledAt_idx" ON "SiteVisit"("projectId", "scheduledAt");

-- CreateIndex
CREATE INDEX "SiteVisit_leadId_idx" ON "SiteVisit"("leadId");

-- CreateIndex
CREATE INDEX "ProjectSuggestion_projectId_idx" ON "ProjectSuggestion"("projectId");

-- CreateIndex
CREATE INDEX "ProjectSuggestion_response_idx" ON "ProjectSuggestion"("response");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectSuggestion_leadId_projectId_key" ON "ProjectSuggestion"("leadId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppTemplate_name_key" ON "WhatsAppTemplate"("name");

-- CreateIndex
CREATE INDEX "Document_siteVisitId_idx" ON "Document"("siteVisitId");

-- CreateIndex
CREATE INDEX "LeadActivity_followUpId_idx" ON "LeadActivity"("followUpId");

-- CreateIndex
CREATE INDEX "LeadActivity_siteVisitId_idx" ON "LeadActivity"("siteVisitId");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_siteVisitId_fkey" FOREIGN KEY ("siteVisitId") REFERENCES "SiteVisit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadActivity" ADD CONSTRAINT "LeadActivity_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "WhatsAppTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadActivity" ADD CONSTRAINT "LeadActivity_followUpId_fkey" FOREIGN KEY ("followUpId") REFERENCES "FollowUp"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadActivity" ADD CONSTRAINT "LeadActivity_siteVisitId_fkey" FOREIGN KEY ("siteVisitId") REFERENCES "SiteVisit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_siteVisitId_fkey" FOREIGN KEY ("siteVisitId") REFERENCES "SiteVisit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteVisit" ADD CONSTRAINT "SiteVisit_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteVisit" ADD CONSTRAINT "SiteVisit_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteVisit" ADD CONSTRAINT "SiteVisit_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteVisit" ADD CONSTRAINT "SiteVisit_coordinatorId_fkey" FOREIGN KEY ("coordinatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteVisit" ADD CONSTRAINT "SiteVisit_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteVisit" ADD CONSTRAINT "SiteVisit_rescheduledFromId_fkey" FOREIGN KEY ("rescheduledFromId") REFERENCES "SiteVisit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteVisit" ADD CONSTRAINT "SiteVisit_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectSuggestion" ADD CONSTRAINT "ProjectSuggestion_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectSuggestion" ADD CONSTRAINT "ProjectSuggestion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectSuggestion" ADD CONSTRAINT "ProjectSuggestion_sharedById_fkey" FOREIGN KEY ("sharedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectSuggestion" ADD CONSTRAINT "ProjectSuggestion_respondedById_fkey" FOREIGN KEY ("respondedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ───────────── Phase 2 database-enforced rules ─────────────

-- Follow-ups: a pending follow-up has no close stamp; a closed one always has one.
ALTER TABLE "FollowUp" ADD CONSTRAINT followup_closed_ck CHECK (("status" = 'PENDING') = ("closedAt" IS NULL));
ALTER TABLE "FollowUp" ADD CONSTRAINT followup_action_ck CHECK (length(btrim("action")) > 0);
ALTER TABLE "FollowUp" ADD CONSTRAINT followup_postpone_ck CHECK ("postponeCount" >= 0);
-- One open next step per enquiry, so "next follow-up" is never ambiguous.
CREATE UNIQUE INDEX followup_one_pending_per_lead ON "FollowUp" ("leadId") WHERE "status" = 'PENDING';
CREATE TRIGGER followup_no_delete BEFORE DELETE ON "FollowUp" FOR EACH ROW EXECUTE FUNCTION bbit_block_delete();

-- Site visits: only a scheduled visit is open; a completed visit records when it happened.
ALTER TABLE "SiteVisit" ADD CONSTRAINT sitevisit_closed_ck CHECK (("status" = 'SCHEDULED') = ("closedAt" IS NULL));
ALTER TABLE "SiteVisit" ADD CONSTRAINT sitevisit_completed_ck CHECK ("status" <> 'COMPLETED' OR "visitedAt" IS NOT NULL);
ALTER TABLE "SiteVisit" ADD CONSTRAINT sitevisit_reschedule_ck CHECK ("rescheduledFromId" IS NULL OR "rescheduledFromId" <> "id");
CREATE UNIQUE INDEX sitevisit_one_open_per_lead_project ON "SiteVisit" ("leadId", "projectId") WHERE "status" = 'SCHEDULED';
CREATE TRIGGER sitevisit_no_delete BEFORE DELETE ON "SiteVisit" FOR EACH ROW EXECUTE FUNCTION bbit_block_delete();

-- Project suggestions: shared at least once; an answered suggestion records when.
ALTER TABLE "ProjectSuggestion" ADD CONSTRAINT suggestion_share_ck CHECK ("shareCount" >= 1);
ALTER TABLE "ProjectSuggestion" ADD CONSTRAINT suggestion_response_ck CHECK (("response" = 'AWAITING') = ("respondedAt" IS NULL));
ALTER TABLE "ProjectSuggestion" ADD CONSTRAINT suggestion_distance_ck CHECK ("distanceKm" IS NULL OR "distanceKm" >= 0);
CREATE TRIGGER suggestion_no_delete BEFORE DELETE ON "ProjectSuggestion" FOR EACH ROW EXECUTE FUNCTION bbit_block_delete();

-- WhatsApp templates are deactivated, never deleted (history refers to them).
ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT template_text_ck CHECK (length(btrim("name")) > 0 AND length(btrim("body")) > 0 AND length("body") <= 4096);
CREATE TRIGGER template_no_delete BEFORE DELETE ON "WhatsAppTemplate" FOR EACH ROW EXECUTE FUNCTION bbit_block_delete();
