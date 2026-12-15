-- CreateTable
CREATE TABLE "Category" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductTemplate" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "enName" TEXT,
    "categoryId" INTEGER,
    "mainImage" TEXT,
    "material" TEXT,
    "weightGrams" INTEGER,
    "process" TEXT,
    "leadTimeHours" INTEGER NOT NULL DEFAULT 48,
    "description" TEXT,
    "tags" TEXT[],
    "published" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TemplateColor" (
    "id" SERIAL NOT NULL,
    "templateId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "hex" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "TemplateColor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TemplateSize" (
    "id" SERIAL NOT NULL,
    "templateId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "TemplateSize_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TemplateVariant" (
    "id" SERIAL NOT NULL,
    "templateId" INTEGER NOT NULL,
    "colorName" TEXT NOT NULL,
    "sizeName" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "TemplateVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrintSurface" (
    "id" SERIAL NOT NULL,
    "templateId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "mockupImage" TEXT,
    "areaX" INTEGER NOT NULL,
    "areaY" INTEGER NOT NULL,
    "areaW" INTEGER NOT NULL,
    "areaH" INTEGER NOT NULL,
    "printWidthCm" DOUBLE PRECISION NOT NULL,
    "printHeightCm" DOUBLE PRECISION NOT NULL,
    "dpi" INTEGER NOT NULL DEFAULT 150,
    "sort" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PrintSurface_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ArtFolder" (
    "id" SERIAL NOT NULL,
    "merchantId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtFolder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ArtImage" (
    "id" SERIAL NOT NULL,
    "merchantId" INTEGER NOT NULL,
    "folderId" INTEGER,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtImage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MyProduct" (
    "id" SERIAL NOT NULL,
    "merchantId" INTEGER NOT NULL,
    "createdById" INTEGER NOT NULL,
    "templateId" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "colors" TEXT[],
    "sizes" TEXT[],
    "designs" JSONB NOT NULL,
    "mainPreview" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MyProduct_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductTemplate_code_key" ON "ProductTemplate"("code");

-- CreateIndex
CREATE UNIQUE INDEX "TemplateVariant_templateId_colorName_sizeName_key" ON "TemplateVariant"("templateId", "colorName", "sizeName");

-- CreateIndex
CREATE UNIQUE INDEX "MyProduct_code_key" ON "MyProduct"("code");

-- AddForeignKey
ALTER TABLE "ProductTemplate" ADD CONSTRAINT "ProductTemplate_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TemplateColor" ADD CONSTRAINT "TemplateColor_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ProductTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TemplateSize" ADD CONSTRAINT "TemplateSize_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ProductTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TemplateVariant" ADD CONSTRAINT "TemplateVariant_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ProductTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrintSurface" ADD CONSTRAINT "PrintSurface_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ProductTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArtImage" ADD CONSTRAINT "ArtImage_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "ArtFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MyProduct" ADD CONSTRAINT "MyProduct_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ProductTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
