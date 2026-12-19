-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('INITIATED', 'CONFIRMED', 'REGISTERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PaymentMode" AS ENUM ('BANK_TRANSFER', 'CHEQUE', 'UPI', 'CASH', 'OTHER');

-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ActivityType" ADD VALUE 'BOOKING_CREATED';
ALTER TYPE "ActivityType" ADD VALUE 'BOOKING_CONFIRMED';
ALTER TYPE "ActivityType" ADD VALUE 'BOOKING_REGISTERED';
ALTER TYPE "ActivityType" ADD VALUE 'BOOKING_CANCELLED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DocumentKind" ADD VALUE 'BOOKING_PROOF';
ALTER TYPE "DocumentKind" ADD VALUE 'INVOICE';
ALTER TYPE "DocumentKind" ADD VALUE 'PAYMENT_PROOF';
ALTER TYPE "DocumentKind" ADD VALUE 'EXPENSE_BILL';

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "bookingId" TEXT,
ADD COLUMN     "expenseId" TEXT,
ADD COLUMN     "invoiceId" TEXT,
ADD COLUMN     "receiptId" TEXT;

-- AlterTable
ALTER TABLE "LeadActivity" ADD COLUMN     "bookingId" TEXT;

-- CreateTable
CREATE TABLE "Booking" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "bookingDate" DATE NOT NULL,
    "saleValue" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "bookingAmount" DECIMAL(14,2),
    "paymentDate" DATE,
    "developerRef" TEXT,
    "agreementDate" DATE,
    "registrationDate" DATE,
    "status" "BookingStatus" NOT NULL DEFAULT 'INITIATED',
    "commissionRuleId" TEXT,
    "expectedCommission" DECIMAL(14,2),
    "triggerDate" DATE,
    "triggerNote" TEXT,
    "notes" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "confirmedById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "cancelledById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommissionInvoice" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "developerId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "invoiceDate" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "taxAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "totalAmount" DECIMAL(14,2) NOT NULL,
    "amountReceived" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'ISSUED',
    "notes" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "cancelledById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,

    CONSTRAINT "CommissionInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommissionInvoiceLine" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "CommissionInvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommissionReceipt" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "receivedDate" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "mode" "PaymentMode" NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "reversedAt" TIMESTAMP(3),
    "reverseReason" TEXT,
    "reversedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "CommissionReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExpenseCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseBudget" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "ExpenseBudget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "expenseDate" DATE NOT NULL,
    "categoryId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "payee" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "paymentMode" "PaymentMode",
    "reference" TEXT,
    "projectId" TEXT,
    "campaignId" TEXT,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'SUBMITTED',
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "decidedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "submittedById" TEXT,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Booking_code_key" ON "Booking"("code");

-- CreateIndex
CREATE INDEX "Booking_leadId_idx" ON "Booking"("leadId");

-- CreateIndex
CREATE INDEX "Booking_projectId_status_idx" ON "Booking"("projectId", "status");

-- CreateIndex
CREATE INDEX "Booking_unitId_idx" ON "Booking"("unitId");

-- CreateIndex
CREATE INDEX "Booking_status_bookingDate_idx" ON "Booking"("status", "bookingDate");

-- CreateIndex
CREATE UNIQUE INDEX "CommissionInvoice_code_key" ON "CommissionInvoice"("code");

-- CreateIndex
CREATE UNIQUE INDEX "CommissionInvoice_invoiceNumber_key" ON "CommissionInvoice"("invoiceNumber");

-- CreateIndex
CREATE INDEX "CommissionInvoice_developerId_idx" ON "CommissionInvoice"("developerId");

-- CreateIndex
CREATE INDEX "CommissionInvoice_projectId_idx" ON "CommissionInvoice"("projectId");

-- CreateIndex
CREATE INDEX "CommissionInvoice_status_dueDate_idx" ON "CommissionInvoice"("status", "dueDate");

-- CreateIndex
CREATE INDEX "CommissionInvoice_invoiceDate_idx" ON "CommissionInvoice"("invoiceDate");

-- CreateIndex
CREATE INDEX "CommissionInvoiceLine_bookingId_idx" ON "CommissionInvoiceLine"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "CommissionInvoiceLine_invoiceId_bookingId_key" ON "CommissionInvoiceLine"("invoiceId", "bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "CommissionReceipt_code_key" ON "CommissionReceipt"("code");

-- CreateIndex
CREATE INDEX "CommissionReceipt_invoiceId_idx" ON "CommissionReceipt"("invoiceId");

-- CreateIndex
CREATE INDEX "CommissionReceipt_receivedDate_idx" ON "CommissionReceipt"("receivedDate");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategory_name_key" ON "ExpenseCategory"("name");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseBudget_categoryId_month_key" ON "ExpenseBudget"("categoryId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_code_key" ON "Expense"("code");

-- CreateIndex
CREATE INDEX "Expense_status_expenseDate_idx" ON "Expense"("status", "expenseDate");

-- CreateIndex
CREATE INDEX "Expense_categoryId_idx" ON "Expense"("categoryId");

-- CreateIndex
CREATE INDEX "Expense_projectId_idx" ON "Expense"("projectId");

-- CreateIndex
CREATE INDEX "Expense_campaignId_idx" ON "Expense"("campaignId");

-- CreateIndex
CREATE INDEX "Document_bookingId_idx" ON "Document"("bookingId");

-- CreateIndex
CREATE INDEX "Document_invoiceId_idx" ON "Document"("invoiceId");

-- CreateIndex
CREATE INDEX "Document_receiptId_idx" ON "Document"("receiptId");

-- CreateIndex
CREATE INDEX "Document_expenseId_idx" ON "Document"("expenseId");

-- CreateIndex
CREATE INDEX "LeadActivity_bookingId_idx" ON "LeadActivity"("bookingId");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "CommissionInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "CommissionReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadActivity" ADD CONSTRAINT "LeadActivity_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_commissionRuleId_fkey" FOREIGN KEY ("commissionRuleId") REFERENCES "CommissionRule"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionInvoice" ADD CONSTRAINT "CommissionInvoice_developerId_fkey" FOREIGN KEY ("developerId") REFERENCES "Developer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionInvoice" ADD CONSTRAINT "CommissionInvoice_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionInvoice" ADD CONSTRAINT "CommissionInvoice_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionInvoice" ADD CONSTRAINT "CommissionInvoice_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionInvoiceLine" ADD CONSTRAINT "CommissionInvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "CommissionInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionInvoiceLine" ADD CONSTRAINT "CommissionInvoiceLine_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionReceipt" ADD CONSTRAINT "CommissionReceipt_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "CommissionInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionReceipt" ADD CONSTRAINT "CommissionReceipt_reversedById_fkey" FOREIGN KEY ("reversedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionReceipt" ADD CONSTRAINT "CommissionReceipt_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseBudget" ADD CONSTRAINT "ExpenseBudget_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ExpenseCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseBudget" ADD CONSTRAINT "ExpenseBudget_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ExpenseCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ───────────── Phase 3 rules enforced by the database ─────────────

-- Bookings: a unit has at most one live booking; amounts and lifecycle stay consistent.
CREATE UNIQUE INDEX booking_one_active_per_unit ON "Booking" ("unitId") WHERE "status" <> 'CANCELLED';
ALTER TABLE "Booking" ADD CONSTRAINT booking_amounts_ck CHECK (
  "saleValue" > 0
  AND ("bookingAmount" IS NULL OR ("bookingAmount" >= 0 AND "bookingAmount" <= "saleValue"))
  AND ("paymentDate" IS NULL OR "bookingAmount" IS NOT NULL)
  AND ("expectedCommission" IS NULL OR "expectedCommission" >= 0)
);
ALTER TABLE "Booking" ADD CONSTRAINT booking_confirmed_ck CHECK (
  "status" NOT IN ('CONFIRMED', 'REGISTERED')
  OR ("confirmedAt" IS NOT NULL AND "commissionRuleId" IS NOT NULL AND "expectedCommission" IS NOT NULL)
);
ALTER TABLE "Booking" ADD CONSTRAINT booking_registered_ck CHECK ("status" <> 'REGISTERED' OR "registrationDate" IS NOT NULL);
ALTER TABLE "Booking" ADD CONSTRAINT booking_cancel_ck CHECK (
  ("status" = 'CANCELLED') = ("cancelledAt" IS NOT NULL) AND ("cancelledAt" IS NULL OR "cancelReason" IS NOT NULL)
);
CREATE TRIGGER booking_no_delete BEFORE DELETE ON "Booking" FOR EACH ROW EXECUTE FUNCTION bbit_block_delete();

-- Commission invoices: totals add up, receipts never exceed the total, status matches the money.
CREATE UNIQUE INDEX invoice_number_ci ON "CommissionInvoice" (lower("invoiceNumber"));
ALTER TABLE "CommissionInvoice" ADD CONSTRAINT invoice_amounts_ck CHECK (
  "amount" > 0 AND "taxAmount" >= 0 AND "totalAmount" = "amount" + "taxAmount"
  AND "amountReceived" >= 0 AND "amountReceived" <= "totalAmount" AND "dueDate" >= "invoiceDate"
);
ALTER TABLE "CommissionInvoice" ADD CONSTRAINT invoice_status_ck CHECK (
  CASE "status"
    WHEN 'ISSUED' THEN "amountReceived" = 0 AND "cancelledAt" IS NULL
    WHEN 'PARTIALLY_PAID' THEN "amountReceived" > 0 AND "amountReceived" < "totalAmount" AND "cancelledAt" IS NULL
    WHEN 'PAID' THEN "amountReceived" = "totalAmount" AND "cancelledAt" IS NULL
    WHEN 'CANCELLED' THEN "amountReceived" = 0 AND "cancelledAt" IS NOT NULL AND "cancelReason" IS NOT NULL
  END
);
CREATE TRIGGER invoice_no_delete BEFORE DELETE ON "CommissionInvoice" FOR EACH ROW EXECUTE FUNCTION bbit_block_delete();

-- Issued amounts cannot be changed (cancel and reissue instead).
CREATE OR REPLACE FUNCTION bbit_invoice_amounts_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW."amount" <> OLD."amount" OR NEW."taxAmount" <> OLD."taxAmount" OR NEW."totalAmount" <> OLD."totalAmount"
     OR NEW."invoiceNumber" <> OLD."invoiceNumber" OR NEW."projectId" <> OLD."projectId" OR NEW."developerId" <> OLD."developerId"
     OR NEW."invoiceDate" <> OLD."invoiceDate" THEN
    RAISE EXCEPTION 'Issued invoice amounts, number, date and parties cannot be changed';
  END IF;
  IF OLD."status" = 'CANCELLED' THEN
    RAISE EXCEPTION 'A cancelled invoice cannot be changed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER invoice_amounts_fixed BEFORE UPDATE ON "CommissionInvoice" FOR EACH ROW EXECUTE FUNCTION bbit_invoice_amounts_fixed();

ALTER TABLE "CommissionInvoiceLine" ADD CONSTRAINT invoice_line_amount_ck CHECK ("amount" > 0);
CREATE TRIGGER invoice_line_append_only BEFORE UPDATE OR DELETE ON "CommissionInvoiceLine" FOR EACH ROW EXECUTE FUNCTION bbit_block_mutation();

-- Receipts: positive amounts; the only permitted change is a one-time reversal with a reason.
ALTER TABLE "CommissionReceipt" ADD CONSTRAINT receipt_amount_ck CHECK ("amount" > 0);
ALTER TABLE "CommissionReceipt" ADD CONSTRAINT receipt_reversal_ck CHECK (("reversedAt" IS NULL) = ("reverseReason" IS NULL));
CREATE OR REPLACE FUNCTION bbit_receipt_reverse_only() RETURNS trigger AS $$
BEGIN
  IF OLD."reversedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'A reversed receipt cannot be changed';
  END IF;
  IF NEW."invoiceId" <> OLD."invoiceId" OR NEW."amount" <> OLD."amount" OR NEW."receivedDate" <> OLD."receivedDate"
     OR NEW."mode" <> OLD."mode" OR NEW."reference" IS DISTINCT FROM OLD."reference" OR NEW."code" <> OLD."code" THEN
    RAISE EXCEPTION 'Receipts cannot be edited; reverse it and record a new one';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER receipt_reverse_only BEFORE UPDATE ON "CommissionReceipt" FOR EACH ROW EXECUTE FUNCTION bbit_receipt_reverse_only();
CREATE TRIGGER receipt_no_delete BEFORE DELETE ON "CommissionReceipt" FOR EACH ROW EXECUTE FUNCTION bbit_block_delete();

-- Expenses and budgets.
ALTER TABLE "Expense" ADD CONSTRAINT expense_amount_ck CHECK ("amount" > 0 AND length(trim("payee")) > 0 AND length(trim("description")) > 0);
ALTER TABLE "Expense" ADD CONSTRAINT expense_decision_ck CHECK (("status" IN ('APPROVED', 'REJECTED')) = ("decidedAt" IS NOT NULL));
CREATE TRIGGER expense_no_delete BEFORE DELETE ON "Expense" FOR EACH ROW EXECUTE FUNCTION bbit_block_delete();
ALTER TABLE "ExpenseBudget" ADD CONSTRAINT budget_ck CHECK ("amount" >= 0 AND EXTRACT(DAY FROM "month") = 1);
CREATE UNIQUE INDEX expense_category_name_ci ON "ExpenseCategory" (lower("name"));
CREATE TRIGGER expense_category_no_delete BEFORE DELETE ON "ExpenseCategory" FOR EACH ROW EXECUTE FUNCTION bbit_block_delete();

-- Standard operating-expense categories (configuration, not transactions). Rename or deactivate as needed.
INSERT INTO "ExpenseCategory" ("id", "name", "description", "updatedAt") VALUES
  (gen_random_uuid()::text, 'Salaries & wages', 'Staff salaries, incentives and contractor fees', now()),
  (gen_random_uuid()::text, 'Office rent & utilities', 'Rent, electricity, internet, maintenance', now()),
  (gen_random_uuid()::text, 'Travel & site visits', 'Fuel, cabs and travel for customer site visits and developer meetings', now()),
  (gen_random_uuid()::text, 'Marketing (non-ad)', 'Creatives, agency fees, printing, events. Ad platform spend is recorded on campaigns.', now()),
  (gen_random_uuid()::text, 'Software & subscriptions', 'CRM, telephony, WhatsApp, software licences', now()),
  (gen_random_uuid()::text, 'Professional fees', 'Legal, accounting, consulting', now()),
  (gen_random_uuid()::text, 'Office supplies', 'Stationery and consumables', now()),
  (gen_random_uuid()::text, 'Other', 'Anything not covered above', now());
