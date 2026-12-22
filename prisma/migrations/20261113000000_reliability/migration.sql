-- DropForeignKey
ALTER TABLE "order_status_histories" DROP CONSTRAINT "order_status_histories_changed_by_fkey";

-- AlterTable
ALTER TABLE "cart_items" ADD COLUMN     "reserved_attempt_id" TEXT;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "checkout_url" VARCHAR(500);

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "address_snapshot" JSONB,
ADD COLUMN     "customer_snapshot" JSONB;

-- AlterTable
ALTER TABLE "order_status_histories" ADD COLUMN     "reason" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'ADMIN',
ALTER COLUMN "changed_by" DROP NOT NULL;

-- CreateTable
CREATE TABLE "checkout_attempts" (
    "id" VARCHAR(36) NOT NULL,
    "user_id" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "provider_request_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'INITIALIZING',
    "next_check_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "checkout_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cart_merges" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cart_merges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "background_jobs" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "run_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_until" TIMESTAMP(3),
    "lease_token" TEXT,
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "background_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_limit_buckets" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rate_limit_buckets_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "checkout_attempts_order_id_key" ON "checkout_attempts"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "checkout_attempts_provider_request_id_key" ON "checkout_attempts"("provider_request_id");

-- CreateIndex
CREATE INDEX "checkout_attempts_status_next_check_at_idx" ON "checkout_attempts"("status", "next_check_at");

-- CreateIndex
CREATE UNIQUE INDEX "background_jobs_key_key" ON "background_jobs"("key");

-- CreateIndex
CREATE INDEX "background_jobs_status_run_at_idx" ON "background_jobs"("status", "run_at");

-- CreateIndex
CREATE INDEX "rate_limit_buckets_expires_at_idx" ON "rate_limit_buckets"("expires_at");

-- CreateIndex
CREATE INDEX "orders_status_created_at_idx" ON "orders"("status", "created_at");

-- CreateIndex
CREATE INDEX "orders_user_id_created_at_id_idx" ON "orders"("user_id", "created_at", "id");

-- AddForeignKey
ALTER TABLE "order_status_histories" ADD CONSTRAINT "order_status_histories_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkout_attempts" ADD CONSTRAINT "checkout_attempts_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Preserve existing payment URLs only when they are HTTPS DOKU URLs.
UPDATE payments SET checkout_url=receipt_url, receipt_url=NULL WHERE receipt_url ~ '^https://([a-zA-Z0-9-]+\.)*doku\.com(/|$)';
UPDATE orders o SET customer_snapshot=jsonb_build_object('id',o.user_id,'firstName',COALESCE(u.name,''),'lastName','','email',COALESCE(u.email,''),'phone',COALESCE(a.phone,u.phone,''))
FROM users u LEFT JOIN checkout_addresses a ON FALSE WHERE o.user_id=u.id AND o.customer_snapshot IS NULL;
UPDATE orders o SET customer_snapshot=l.request_body->'customer' FROM (SELECT DISTINCT ON (order_number) * FROM checkout_logs ORDER BY order_number,created_at DESC) l
WHERE l.order_number=o.order_number AND l.request_body->'customer'->>'id'=o.user_id AND l.request_body->'customer'->>'phone' IS NOT NULL;
UPDATE orders o SET address_snapshot=jsonb_build_object('recipientName',a.recipient_name,'phone',a.phone,'address',a.address,'city',a.city,'postalCode',a.postal_code)
FROM checkout_addresses a WHERE o.address_id=a.id;
-- Logs are diagnostics, not storage for customer identity or provider tokens.
UPDATE checkout_logs SET request_body=NULL,raw_response=NULL,message=CASE WHEN status='SUCCESS' THEN 'Checkout created.' ELSE 'Historical checkout failure.' END;
UPDATE payment_logs SET payload=jsonb_build_object('event','HISTORICAL','redacted',true);
ALTER TABLE cart_items ADD CONSTRAINT cart_quantity_bounds CHECK (quantity BETWEEN 1 AND 10) NOT VALID;

-- Existing pending checkouts also participate in provider reconciliation.
INSERT INTO checkout_attempts (id,user_id,fingerprint,order_id,provider_request_id,status,next_check_at,updated_at)
SELECT COALESCE(o.checkout_attempt_id,o.id),o.user_id,'legacy',o.id,'legacy:'||o.id,'UNKNOWN',CURRENT_TIMESTAMP+INTERVAL '1 minute',CURRENT_TIMESTAMP
FROM orders o JOIN payments p ON p.order_id=o.id WHERE p.status='PENDING';
UPDATE orders o SET checkout_attempt_id=a.id FROM checkout_attempts a WHERE a.order_id=o.id AND o.checkout_attempt_id IS NULL;

CREATE INDEX "payment_logs_payment_id_created_at_idx" ON payment_logs(payment_id,created_at);
CREATE INDEX "order_status_histories_order_id_created_at_idx" ON order_status_histories(order_id,created_at);
CREATE INDEX "cart_items_reserved_attempt_id_idx" ON cart_items(reserved_attempt_id);
