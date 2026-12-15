import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsInt, IsNumber, IsOptional, IsString, Min, ValidateNested } from 'class-validator';
import { AuthUser, CurrentUser, RequirePerms } from '../common/current-user.js';
import { PrismaService } from '../common/prisma.service.js';

class ColorDto { @IsString() name: string; @IsString() hex: string; }
class SizeDto { @IsString() name: string; }
class VariantDto {
  @IsString() colorName: string;
  @IsString() sizeName: string;
  @IsString() sku: string;
  @IsNumber() @Min(0) price: number;
  @IsOptional() @IsBoolean() enabled?: boolean;
}
class SurfaceDto {
  @IsString() name: string;
  @IsOptional() @IsString() mockupImage?: string;
  @IsInt() areaX: number;
  @IsInt() areaY: number;
  @IsInt() @Min(1) areaW: number;
  @IsInt() @Min(1) areaH: number;
  @IsNumber() @Min(0.1) printWidthCm: number;
  @IsNumber() @Min(0.1) printHeightCm: number;
  @IsOptional() @IsInt() dpi?: number;
}
class TemplateDto {
  @IsString() code: string;
  @IsString() name: string;
  @IsOptional() @IsString() enName?: string;
  @IsOptional() @IsInt() categoryId?: number;
  @IsOptional() @IsString() mainImage?: string;
  @IsOptional() @IsString() material?: string;
  @IsOptional() @IsInt() weightGrams?: number;
  @IsOptional() @IsString() process?: string;
  @IsOptional() @IsInt() leadTimeHours?: number;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) tags?: string[];
  @IsOptional() @IsBoolean() published?: boolean;
  @IsArray() @ValidateNested({ each: true }) @Type(() => ColorDto) colors: ColorDto[];
  @IsArray() @ValidateNested({ each: true }) @Type(() => SizeDto) sizes: SizeDto[];
  @IsArray() @ValidateNested({ each: true }) @Type(() => VariantDto) variants: VariantDto[];
  @IsArray() @ValidateNested({ each: true }) @Type(() => SurfaceDto) surfaces: SurfaceDto[];
}
class CategoryDto { @IsString() name: string; @IsOptional() @IsInt() sort?: number; }

const DETAIL = {
  category: true,
  colors: { orderBy: { sort: 'asc' } },
  sizes: { orderBy: { sort: 'asc' } },
  variants: { orderBy: { id: 'asc' } },
  surfaces: { orderBy: { sort: 'asc' } },
} satisfies Prisma.ProductTemplateInclude;

@Injectable()
export class ProductsService {
  constructor(private prisma: PrismaService) {}

  categories() {
    return this.prisma.category.findMany({ orderBy: [{ sort: 'asc' }, { id: 'asc' }] });
  }
  saveCategory(id: number | null, dto: CategoryDto) {
    return id ? this.prisma.category.update({ where: { id }, data: dto }) : this.prisma.category.create({ data: dto });
  }
  async deleteCategory(id: number) {
    if (await this.prisma.productTemplate.count({ where: { categoryId: id } })) throw new BadRequestException('分类下还有产品，不能删除');
    await this.prisma.category.delete({ where: { id } });
    return { ok: true };
  }

  async list(q: { keyword?: string; categoryId?: number; published?: boolean; tag?: string; page: number; pageSize: number }) {
    const where: Prisma.ProductTemplateWhereInput = {
      categoryId: q.categoryId,
      published: q.published,
      ...(q.tag ? { tags: { has: q.tag } } : {}),
      ...(q.keyword ? { OR: [{ name: { contains: q.keyword, mode: 'insensitive' } }, { code: { contains: q.keyword, mode: 'insensitive' } }] } : {}),
    };
    const [total, items] = await Promise.all([
      this.prisma.productTemplate.count({ where }),
      this.prisma.productTemplate.findMany({
        where,
        include: { category: true, sizes: { orderBy: { sort: 'asc' } }, colors: { orderBy: { sort: 'asc' } }, _count: { select: { variants: true, surfaces: true } } },
        orderBy: { id: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);
    // 起价：启用变体里的最低价
    const prices = await this.prisma.templateVariant.groupBy({
      by: ['templateId'],
      where: { templateId: { in: items.map((i) => i.id) }, enabled: true },
      _min: { price: true },
    });
    const min = new Map(prices.map((p) => [p.templateId, p._min.price]));
    return { total, items: items.map((i) => ({ ...i, minPrice: min.get(i.id) ?? null })) };
  }

  async detail(id: number, onlyPublished = false) {
    const t = await this.prisma.productTemplate.findUnique({ where: { id }, include: DETAIL });
    if (!t || (onlyPublished && !t.published)) throw new NotFoundException('产品不存在或已下架');
    return t;
  }

  private validate(dto: TemplateDto) {
    const colors = new Set(dto.colors.map((c) => c.name));
    const sizes = new Set(dto.sizes.map((s) => s.name));
    if (colors.size !== dto.colors.length) throw new BadRequestException('颜色名称有重复');
    if (sizes.size !== dto.sizes.length) throw new BadRequestException('尺码名称有重复');
    for (const v of dto.variants) {
      if (!colors.has(v.colorName) || !sizes.has(v.sizeName)) throw new BadRequestException(`变体 ${v.colorName}/${v.sizeName} 的颜色或尺码不存在`);
    }
    if (!dto.surfaces.length) throw new BadRequestException('至少要有一个印刷面');
  }

  private nested(dto: TemplateDto) {
    return {
      colors: { create: dto.colors.map((c, i) => ({ ...c, sort: i })) },
      sizes: { create: dto.sizes.map((s, i) => ({ ...s, sort: i })) },
      variants: { create: dto.variants.map((v) => ({ ...v, enabled: v.enabled ?? true })) },
      surfaces: { create: dto.surfaces.map((s, i) => ({ ...s, sort: i })) },
    };
  }

  private base(dto: TemplateDto) {
    const { colors, sizes, variants, surfaces, ...rest } = dto;
    return { ...rest, tags: dto.tags ?? [] };
  }

  async create(dto: TemplateDto) {
    this.validate(dto);
    try {
      return await this.prisma.productTemplate.create({ data: { ...this.base(dto), ...this.nested(dto) }, include: DETAIL });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new BadRequestException('产品编码已存在');
      throw e;
    }
  }

  /** 整体替换颜色/尺码/变体/印刷面（模板编辑是一次性保存的表单） */
  async update(id: number, dto: TemplateDto) {
    this.validate(dto);
    await this.detail(id);
    return this.prisma.$transaction(async (tx) => {
      await tx.templateColor.deleteMany({ where: { templateId: id } });
      await tx.templateSize.deleteMany({ where: { templateId: id } });
      await tx.templateVariant.deleteMany({ where: { templateId: id } });
      await tx.printSurface.deleteMany({ where: { templateId: id } });
      return tx.productTemplate.update({ where: { id }, data: { ...this.base(dto), ...this.nested(dto) }, include: DETAIL });
    });
  }

  setPublished(id: number, published: boolean) {
    return this.prisma.productTemplate.update({ where: { id }, data: { published } });
  }

  async remove(id: number) {
    if (await this.prisma.myProduct.count({ where: { templateId: id } })) throw new BadRequestException('已有商户用这个产品做了设计，不能删除，可以下架');
    await this.prisma.productTemplate.delete({ where: { id } });
    return { ok: true };
  }
}

const listQuery = (q: any) => ({
  keyword: q.keyword || undefined,
  categoryId: q.categoryId ? +q.categoryId : undefined,
  tag: q.tag || undefined,
  page: Math.max(1, +q.page || 1),
  pageSize: Math.min(100, +q.pageSize || 20),
});

function platformOnly(u: AuthUser) {
  if (u.accountType !== 'PLATFORM') throw new ForbiddenException('只有平台可以修改产品模板');
}

/** 平台 / 工厂：产品模板管理（菜单 key = templates） */
@Controller('templates')
export class TemplatesController {
  constructor(private svc: ProductsService) {}

  @Get() @RequirePerms('templates:view')
  list(@Query() q: any) {
    return this.svc.list({ ...listQuery(q), published: q.published === undefined || q.published === '' ? undefined : q.published === 'true' });
  }
  @Get(':id') @RequirePerms('templates:view')
  detail(@Param('id', ParseIntPipe) id: number) { return this.svc.detail(id); }
  @Post() @RequirePerms('templates:manage')
  create(@CurrentUser() u: AuthUser, @Body() dto: TemplateDto) { platformOnly(u); return this.svc.create(dto); }
  @Put(':id') @RequirePerms('templates:manage')
  update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: TemplateDto) { platformOnly(u); return this.svc.update(id, dto); }
  @Patch(':id/published') @RequirePerms('templates:manage')
  publish(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body('published') published: boolean) { platformOnly(u); return this.svc.setPublished(id, !!published); }
  @Delete(':id') @RequirePerms('templates:manage')
  remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { platformOnly(u); return this.svc.remove(id); }
}

@Controller('categories')
export class CategoriesController {
  constructor(private svc: ProductsService) {}
  @Get() list() { return this.svc.categories(); }
  @Post() @RequirePerms('templates:manage')
  create(@CurrentUser() u: AuthUser, @Body() dto: CategoryDto) { platformOnly(u); return this.svc.saveCategory(null, dto); }
  @Put(':id') @RequirePerms('templates:manage')
  update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: CategoryDto) { platformOnly(u); return this.svc.saveCategory(id, dto); }
  @Delete(':id') @RequirePerms('templates:manage')
  remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { platformOnly(u); return this.svc.deleteCategory(id); }
}

/** 商户：选品（只能看到已上架的） */
@Controller('catalog')
export class CatalogController {
  constructor(private svc: ProductsService) {}
  @Get() @RequirePerms('choose-product:view', 'designer:view')
  list(@Query() q: any) { return this.svc.list({ ...listQuery(q), published: true }); }
  @Get(':id') @RequirePerms('choose-product:view', 'designer:view')
  detail(@Param('id', ParseIntPipe) id: number) { return this.svc.detail(id, true); }
}

@Module({ controllers: [TemplatesController, CategoriesController, CatalogController], providers: [ProductsService], exports: [ProductsService] })
export class ProductsModule {}
