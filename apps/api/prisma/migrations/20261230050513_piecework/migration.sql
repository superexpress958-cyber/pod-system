-- CreateEnum
CREATE TYPE "WorkClaimStatus" AS ENUM ('PENDING', 'DONE');

-- CreateTable
CREATE TABLE "WorkProcess" (
    "id" SERIAL NOT NULL,
    "factoryId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "excludedTemplateIds" INTEGER[],

    CONSTRAINT "WorkProcess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkPrice" (
    "id" SERIAL NOT NULL,
    "processId" INTEGER NOT NULL,
    "effectiveFrom" TEXT NOT NULL,
    "basePrice" DECIMAL(10,4) NOT NULL,
    "tiers" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkClaim" (
    "id" SERIAL NOT NULL,
    "factoryId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "processId" INTEGER NOT NULL,
    "status" "WorkClaimStatus" NOT NULL DEFAULT 'PENDING',
    "quantity" INTEGER NOT NULL,
    "planName" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "colorName" TEXT NOT NULL,
    "sizeName" TEXT NOT NULL,
    "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" TIMESTAMP(3),
    "workDate" TEXT,

    CONSTRAINT "WorkClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkClaimItem" (
    "id" SERIAL NOT NULL,
    "claimId" INTEGER NOT NULL,
    "processId" INTEGER NOT NULL,
    "produceItemId" INTEGER NOT NULL,

    CONSTRAINT "WorkClaimItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkProcess_factoryId_name_key" ON "WorkProcess"("factoryId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "WorkPrice_processId_effectiveFrom_key" ON "WorkPrice"("processId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "WorkClaim_factoryId_workDate_idx" ON "WorkClaim"("factoryId", "workDate");

-- CreateIndex
CREATE INDEX "WorkClaim_userId_status_idx" ON "WorkClaim"("userId", "status");

-- CreateIndex
CREATE INDEX "WorkClaimItem_claimId_idx" ON "WorkClaimItem"("claimId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkClaimItem_produceItemId_processId_key" ON "WorkClaimItem"("produceItemId", "processId");

-- AddForeignKey
ALTER TABLE "WorkProcess" ADD CONSTRAINT "WorkProcess_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "Factory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkPrice" ADD CONSTRAINT "WorkPrice_processId_fkey" FOREIGN KEY ("processId") REFERENCES "WorkProcess"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkClaim" ADD CONSTRAINT "WorkClaim_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkClaim" ADD CONSTRAINT "WorkClaim_processId_fkey" FOREIGN KEY ("processId") REFERENCES "WorkProcess"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkClaimItem" ADD CONSTRAINT "WorkClaimItem_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "WorkClaim"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkClaimItem" ADD CONSTRAINT "WorkClaimItem_processId_fkey" FOREIGN KEY ("processId") REFERENCES "WorkProcess"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkClaimItem" ADD CONSTRAINT "WorkClaimItem_produceItemId_fkey" FOREIGN KEY ("produceItemId") REFERENCES "ProduceItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 已有的工厂补上计件相关角色（和 claim-helpers.ts 的 FACTORY_ROLES 一致），已有同名角色的不动
INSERT INTO "Role" ("name", "accountType", "factoryId", "permissions", "isAdmin")
SELECT r.name, 'FACTORY', f.id, string_to_array(r.perms, ','), false
FROM "Factory" f CROSS JOIN (VALUES
  ('生产主管', 'need-plan:view,need-plan:manage,processing:view,processing:manage,completed:view,completed:manage,produce-items:view,produce-items:manage,customer-orders:view,customer-orders:manage,work-claim:view,work-claim:manage,work-stats:view,work-stats:manage,work-process:view,work-process:manage,scan-ship:view,scan-ship:manage,scan-multi:view,scan-multi:manage,scan-replenish:view,scan-replenish:manage,grids:view,grids:manage'),
  ('小组长', 'work-claim:view,work-claim:manage,work-stats:view,work-stats:manage,processing:view,produce-items:view'),
  ('财务', 'work-stats:view,work-process:view,work-process:manage'),
  ('计件员工', 'work-claim:view,work-claim:manage')
) AS r(name, perms)
WHERE NOT EXISTS (SELECT 1 FROM "Role" x WHERE x."factoryId" = f.id AND x.name = r.name);
