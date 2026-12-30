-- CreateEnum
CREATE TYPE "StockEntryType" AS ENUM ('TRANSFER', 'IN', 'OUT', 'ADJUST', 'PAY');

-- CreateTable
CREATE TABLE "StockClient" (
    "id" SERIAL NOT NULL,
    "factoryId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockClient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockSku" (
    "id" SERIAL NOT NULL,
    "factoryId" INTEGER NOT NULL,
    "style" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "StockSku_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockEntry" (
    "id" SERIAL NOT NULL,
    "factoryId" INTEGER NOT NULL,
    "type" "StockEntryType" NOT NULL,
    "clientId" INTEGER,
    "fromId" INTEGER,
    "toId" INTEGER,
    "amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidedById" INTEGER,

    CONSTRAINT "StockEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockEntryLine" (
    "id" SERIAL NOT NULL,
    "entryId" INTEGER NOT NULL,
    "skuId" INTEGER NOT NULL,
    "qty" INTEGER NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "counted" INTEGER,
    "was" INTEGER,

    CONSTRAINT "StockEntryLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StockClient_factoryId_name_key" ON "StockClient"("factoryId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "StockSku_factoryId_style_color_size_key" ON "StockSku"("factoryId", "style", "color", "size");

-- CreateIndex
CREATE INDEX "StockEntry_factoryId_createdAt_idx" ON "StockEntry"("factoryId", "createdAt");

-- CreateIndex
CREATE INDEX "StockEntryLine_skuId_idx" ON "StockEntryLine"("skuId");

-- CreateIndex
CREATE INDEX "StockEntryLine_entryId_idx" ON "StockEntryLine"("entryId");

-- AddForeignKey
ALTER TABLE "StockClient" ADD CONSTRAINT "StockClient_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "Factory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockSku" ADD CONSTRAINT "StockSku_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "Factory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockEntry" ADD CONSTRAINT "StockEntry_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "Factory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockEntry" ADD CONSTRAINT "StockEntry_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "StockClient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockEntry" ADD CONSTRAINT "StockEntry_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "StockClient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockEntry" ADD CONSTRAINT "StockEntry_toId_fkey" FOREIGN KEY ("toId") REFERENCES "StockClient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockEntry" ADD CONSTRAINT "StockEntry_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockEntry" ADD CONSTRAINT "StockEntry_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockEntryLine" ADD CONSTRAINT "StockEntryLine_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "StockEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockEntryLine" ADD CONSTRAINT "StockEntryLine_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "StockSku"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 角色：给计件那次建的角色补上库存权限，并新增「仓管员」（和 claim-helpers.ts 的 FACTORY_ROLES 一致）
UPDATE "Role" SET "permissions" = ARRAY(SELECT DISTINCT unnest("permissions" || string_to_array('ledger-entry:view,ledger-entry:manage,ledger-stock:view,ledger-stock:manage,ledger-settle:view,ledger-settle:manage,ledger-log:view,ledger-log:manage,ledger-setup:view,ledger-setup:manage', ','))) WHERE "accountType" = 'FACTORY' AND "name" = '生产主管' AND NOT "isAdmin";
UPDATE "Role" SET "permissions" = ARRAY(SELECT DISTINCT unnest("permissions" || string_to_array('ledger-entry:view,ledger-entry:manage,ledger-stock:view,ledger-log:view', ','))) WHERE "accountType" = 'FACTORY' AND "name" = '小组长' AND NOT "isAdmin";
UPDATE "Role" SET "permissions" = ARRAY(SELECT DISTINCT unnest("permissions" || string_to_array('ledger-settle:view,ledger-settle:manage,ledger-stock:view,ledger-log:view', ','))) WHERE "accountType" = 'FACTORY' AND "name" = '财务' AND NOT "isAdmin";
INSERT INTO "Role" ("name", "accountType", "factoryId", "permissions", "isAdmin")
SELECT '仓管员', 'FACTORY', f.id, string_to_array('ledger-entry:view,ledger-entry:manage,ledger-stock:view,ledger-stock:manage,ledger-log:view,ledger-log:manage,ledger-setup:view,ledger-setup:manage', ','), false FROM "Factory" f
WHERE NOT EXISTS (SELECT 1 FROM "Role" x WHERE x."factoryId" = f.id AND x.name = '仓管员');
