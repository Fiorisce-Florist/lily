-- AlterEnum
ALTER TYPE "delivery_method" ADD VALUE IF NOT EXISTS 'FIORISCE_DELIVERY';

-- AlterTable
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "receipt_url" VARCHAR(500);

-- AlterTable
ALTER TABLE "pickup_availability" ALTER COLUMN "updated_at" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "product_variants" ADD COLUMN IF NOT EXISTS "stems_quantity" INTEGER;

-- CreateTable
CREATE TABLE IF NOT EXISTS "news" (
    "id" TEXT NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "slug" VARCHAR(255) NOT NULL,
    "content" TEXT NOT NULL,
    "excerpt" TEXT,
    "image_url" VARCHAR(500),
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "author_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "news_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "news_slug_key" ON "news"("slug");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "news_author_id_idx" ON "news"("author_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "news_is_published_idx" ON "news"("is_published");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "cart_items_cart_id_idx" ON "cart_items"("cart_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "cart_items_product_id_idx" ON "cart_items"("product_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "order_items_order_id_idx" ON "order_items"("order_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "order_items_product_id_idx" ON "order_items"("product_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "orders_user_id_idx" ON "orders"("user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "orders_address_id_idx" ON "orders"("address_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "payments_order_id_idx" ON "payments"("order_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "product_images_product_id_idx" ON "product_images"("product_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "product_variants_product_id_idx" ON "product_variants"("product_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "products_category_id_idx" ON "products"("category_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "products_status_idx" ON "products"("status");

-- AddForeignKey
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='news_author_id_fkey') THEN ALTER TABLE "news" ADD CONSTRAINT "news_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE; END IF; END $$;

