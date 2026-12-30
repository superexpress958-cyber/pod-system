import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { Prisma, StockEntryType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsEnum, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { AuthUser, CurrentUser, RequirePerms } from '../common/current-user.js';
import { PrismaService } from '../common/prisma.service.js';

const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

class LineDto {
  @IsInt() skuId: number;
  /** 件数；盘点时是实盘数量，可以为 0 */
  @IsInt() @Min(0) @Max(1000000) qty: number;
}
class EntryDto {
  @IsEnum(StockEntryType) type: StockEntryType;
  @IsOptional() @IsInt() clientId?: number;
  @IsOptional() @IsInt() fromId?: number;
  @IsOptional() @IsInt() toId?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(99999999) amount?: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => LineDto) lines?: LineDto[];
}
class ClientDto { @trim() @IsString() @IsNotEmpty({ message: '请填客户名称' }) @MaxLength(40) name: string; }
class GenerateDto {
  @trim() @IsString() @IsNotEmpty({ message: '请填款式' }) @MaxLength(40) style: string;
  @IsArray() @ArrayNotEmpty({ message: '请填颜色' }) @ArrayMaxSize(50) @IsString({ each: true }) colors: string[];
  @IsArray() @ArrayNotEmpty({ message: '请填尺码' }) @ArrayMaxSize(30) @IsString({ each: true }) sizes: string[];
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100000) price: number;
}
class PriceDto {
  @IsArray() @ArrayNotEmpty() @IsInt({ each: true }) ids: number[];
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100000) price: number;
}
class IdsDto { @IsArray() @ArrayNotEmpty() @IsInt({ each: true }) ids: number[]; }

const ENTRY_INCLUDE = {
  client: { select: { id: true, name: true } }, from: { select: { id: true, name: true } }, to: { select: { id: true, name: true } },
  createdBy: { select: { username: true, nickname: true } }, voidedBy: { select: { username: true, nickname: true } },
  lines: { include: { sku: { select: { style: true, color: true, size: true } } }, orderBy: { id: 'asc' } },
} satisfies Prisma.StockEntryInclude;

function factoryOf(u: AuthUser) {
  if (u.accountType !== 'FACTORY' || !u.factoryId) throw new ForbiddenException('只有工厂账号可以使用库存台账');
  return u.factoryId;
}

@Injectable()
export class LedgerService {
  constructor(private prisma: PrismaService) {}

  /** 由没作废的流水算出每个客户每个 SKU 的库存 */
  private stockRows(db: Prisma.TransactionClient, fid: number) {
    return db.$queryRaw<{ clientId: number; skuId: number; qty: number }[]>`
      SELECT m.cid AS "clientId", m."skuId", sum(m.q)::int AS qty FROM (
        SELECT e."clientId" AS cid, l."skuId", CASE WHEN e.type = 'OUT' THEN -l.qty ELSE l.qty END AS q
          FROM "StockEntry" e JOIN "StockEntryLine" l ON l."entryId" = e.id
          WHERE e."factoryId" = ${fid} AND e."voidedAt" IS NULL AND e.type IN ('IN', 'OUT', 'ADJUST')
        UNION ALL
        SELECT e."fromId", l."skuId", -l.qty FROM "StockEntry" e JOIN "StockEntryLine" l ON l."entryId" = e.id
          WHERE e."factoryId" = ${fid} AND e."voidedAt" IS NULL AND e.type = 'TRANSFER'
        UNION ALL
        SELECT e."toId", l."skuId", l.qty FROM "StockEntry" e JOIN "StockEntryLine" l ON l."entryId" = e.id
          WHERE e."factoryId" = ${fid} AND e."voidedAt" IS NULL AND e.type = 'TRANSFER'
      ) m GROUP BY m.cid, m."skuId" HAVING sum(m.q) <> 0`;
  }

  async base(fid: number) {
    const [clients, skus, stock] = await Promise.all([
      this.prisma.stockClient.findMany({ where: { factoryId: fid }, orderBy: [{ sort: 'asc' }, { id: 'asc' }], select: { id: true, name: true } }),
      this.prisma.stockSku.findMany({ where: { factoryId: fid }, orderBy: { id: 'asc' }, select: { id: true, style: true, color: true, size: true, price: true, archived: true } }),
      this.stockRows(this.prisma, fid),
    ]);
    return { clients, skus: skus.map((s) => ({ ...s, price: Number(s.price) })), stock };
  }

  /** 客户两两之间的欠款：net > 0 表示 a 欠 b */
  async settle(fid: number) {
    const [clients, rows] = await Promise.all([
      this.prisma.stockClient.findMany({ where: { factoryId: fid }, orderBy: [{ sort: 'asc' }, { id: 'asc' }], select: { id: true, name: true } }),
      this.prisma.stockEntry.groupBy({ by: ['type', 'fromId', 'toId'], where: { factoryId: fid, voidedAt: null, type: { in: ['TRANSFER', 'PAY'] } }, _sum: { amount: true }, _count: true }),
    ]);
    // owes[x>y]：x 欠 y。调货是收货方欠出货方，付款抵扣付款方的欠款
    const owes = new Map<string, Prisma.Decimal>();
    const counts = new Map<string, number>();
    for (const r of rows) {
      const [debtor, creditor, sign] = r.type === 'TRANSFER' ? [r.toId, r.fromId, 1] : [r.fromId, r.toId, -1];
      const k = `${debtor}>${creditor}`;
      owes.set(k, (owes.get(k) ?? new Prisma.Decimal(0)).add((r._sum.amount ?? new Prisma.Decimal(0)).mul(sign)));
      const ck = [r.fromId!, r.toId!].sort((a, b) => a - b).join('-');
      counts.set(ck, (counts.get(ck) ?? 0) + r._count);
    }
    const pairs = clients.flatMap((a, i) => clients.slice(i + 1).map((b) => ({
      a, b,
      net: (owes.get(`${a.id}>${b.id}`) ?? new Prisma.Decimal(0)).sub(owes.get(`${b.id}>${a.id}`) ?? 0).toNumber(),
      count: counts.get([a.id, b.id].sort((x, y) => x - y).join('-')) ?? 0,
    })));
    return { clients, pairs };
  }

  async entries(fid: number, q: any, showMoney: boolean) {
    const cid = q.clientId ? +q.clientId : undefined;
    const pair = q.pair ? String(q.pair).split('-').map(Number) : undefined;
    const where: Prisma.StockEntryWhereInput = {
      factoryId: fid,
      ...(cid ? { OR: [{ clientId: cid }, { fromId: cid }, { toId: cid }] } : {}),
      ...(pair?.length === 2 ? { type: { in: ['TRANSFER', 'PAY'] }, voidedAt: null, OR: [{ fromId: pair[0], toId: pair[1] }, { fromId: pair[1], toId: pair[0] }] } : {}),
      // 看不到欠款的角色，流水里也不显示付款
      ...(showMoney ? {} : { NOT: { type: 'PAY' } }),
    };
    const page = Math.max(1, +q.page || 1);
    const pageSize = Math.min(100, Math.max(1, +q.pageSize || 50));
    const [total, items] = await Promise.all([
      this.prisma.stockEntry.count({ where }),
      this.prisma.stockEntry.findMany({ where, include: ENTRY_INCLUDE, orderBy: { id: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    return { total, items: items.map((e) => ({ ...e, amount: showMoney ? Number(e.amount) : null, lines: e.lines.map((l) => ({ ...l, price: showMoney ? Number(l.price) : null })) })) };
  }

  async createEntry(u: AuthUser, dto: EntryDto) {
    const fid = factoryOf(u);
    const two = dto.type === 'TRANSFER' || dto.type === 'PAY';
    if (dto.type === 'PAY' && !u.permissions.includes('ledger-settle:manage')) throw new ForbiddenException('没有权限记录付款');
    const parties = two ? [dto.fromId, dto.toId] : [dto.clientId];
    if (parties.some((x) => !x)) throw new BadRequestException('请选择客户');
    if (two && dto.fromId === dto.toId) throw new BadRequestException('要选两个不同的客户');
    if ((await this.prisma.stockClient.count({ where: { factoryId: fid, id: { in: parties as number[] } } })) !== parties.length) throw new BadRequestException('客户不存在');
    const base = {
      factoryId: fid, type: dto.type, note: dto.note?.trim() || null, createdById: u.id,
      ...(two ? { fromId: dto.fromId, toId: dto.toId } : { clientId: dto.clientId }),
    };
    if (dto.type === 'PAY') {
      if (!dto.amount) throw new BadRequestException('请填写付款金额');
      return this.prisma.stockEntry.create({ data: { ...base, amount: dto.amount } });
    }

    const lines = (dto.lines ?? []).filter((l) => dto.type === 'ADJUST' || l.qty > 0);
    if (!lines.length) throw new BadRequestException('请至少填一个尺码的数量');
    if (new Set(lines.map((l) => l.skuId)).size !== lines.length) throw new BadRequestException('同一个 SKU 填了两次');
    const skus = await this.prisma.stockSku.findMany({ where: { factoryId: fid, archived: false, id: { in: lines.map((l) => l.skuId) } } });
    if (skus.length !== lines.length) throw new BadRequestException('有的 SKU 不存在或已停用，请刷新');
    const priceOf = (id: number) => skus.find((s) => s.id === id)!.price;

    return this.prisma.$transaction(async (tx) => {
      // 盘点要拿“当时的账面数”算差额，同一工厂的录入排队，避免两个人同时盘点算错
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${fid}::int, 7002::int)`;
      let data: { skuId: number; qty: number; price: Prisma.Decimal; counted?: number; was?: number }[];
      let amount = new Prisma.Decimal(0);
      if (dto.type === 'ADJUST') {
        const stock = await this.stockRows(tx, fid);
        data = lines
          .map((l) => {
            const was = stock.find((s) => s.clientId === dto.clientId && s.skuId === l.skuId)?.qty ?? 0;
            return { skuId: l.skuId, qty: l.qty - was, counted: l.qty, was, price: priceOf(l.skuId) };
          })
          .filter((l) => l.qty !== 0);
        if (!data.length) throw new BadRequestException('实盘数量和账面一致，不用调整');
      } else {
        data = lines.map((l) => ({ skuId: l.skuId, qty: l.qty, price: priceOf(l.skuId) }));
        if (dto.type === 'TRANSFER') for (const l of data) amount = amount.add(l.price.mul(l.qty));
      }
      return tx.stockEntry.create({ data: { ...base, amount, lines: { create: data } } });
    });
  }

  async voidEntry(u: AuthUser, id: number) {
    const fid = factoryOf(u);
    const e = await this.prisma.stockEntry.findFirst({ where: { id, factoryId: fid } });
    if (!e) throw new NotFoundException('流水不存在');
    if (e.type === 'PAY' && !u.permissions.includes('ledger-settle:manage')) throw new ForbiddenException('没有权限作废付款');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${fid}::int, 7002::int)`;
      const r = await tx.stockEntry.updateMany({ where: { id, voidedAt: null }, data: { voidedAt: new Date(), voidedById: u.id } });
      if (!r.count) throw new BadRequestException('这条已经作废了');
      return { ok: true };
    });
  }

  // ---------------- 客户和 SKU ----------------
  async saveClient(fid: number, id: number | null, name: string) {
    if (id && !(await this.prisma.stockClient.findFirst({ where: { id, factoryId: fid } }))) throw new NotFoundException('客户不存在');
    if (await this.prisma.stockClient.findFirst({ where: { factoryId: fid, name, id: id ? { not: id } : undefined } })) throw new BadRequestException('已经有同名的客户');
    if (id) return this.prisma.stockClient.update({ where: { id }, data: { name } });
    return this.prisma.stockClient.create({ data: { factoryId: fid, name, sort: (await this.prisma.stockClient.count({ where: { factoryId: fid } })) + 1 } });
  }

  /** 款式 × 颜色 × 尺码 批量生成；已有的跳过，停用的恢复 */
  async generate(fid: number, dto: GenerateDto) {
    const clean = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];
    const colors = clean(dto.colors);
    const sizes = clean(dto.sizes.map((s) => s.toUpperCase()));
    if (!colors.length || !sizes.length) throw new BadRequestException('颜色和尺码都要填');
    return this.prisma.$transaction(async (tx) => {
      const restored = await tx.stockSku.updateMany({ where: { factoryId: fid, style: dto.style, color: { in: colors }, size: { in: sizes }, archived: true }, data: { archived: false } });
      const created = await tx.stockSku.createMany({ data: colors.flatMap((color) => sizes.map((size) => ({ factoryId: fid, style: dto.style, color, size, price: dto.price }))), skipDuplicates: true });
      if (!created.count && !restored.count) throw new BadRequestException('这些 SKU 都已经存在');
      return { created: created.count, restored: restored.count };
    });
  }

  setPrice(fid: number, dto: PriceDto) { return this.prisma.stockSku.updateMany({ where: { factoryId: fid, id: { in: dto.ids } }, data: { price: dto.price } }); }
  archive(fid: number, ids: number[]) { return this.prisma.stockSku.updateMany({ where: { factoryId: fid, id: { in: ids } }, data: { archived: true } }); }
}

const seesMoney = (u: AuthUser) => u.permissions.includes('ledger-settle:view');

@Controller('ledger')
export class LedgerController {
  constructor(private svc: LedgerService) {}

  @Get('base') @RequirePerms('ledger-entry:view', 'ledger-stock:view', 'ledger-setup:view', 'ledger-log:view')
  base(@CurrentUser() u: AuthUser) { return this.svc.base(factoryOf(u)); }
  @Get('settle') @RequirePerms('ledger-settle:view')
  settle(@CurrentUser() u: AuthUser) { return this.svc.settle(factoryOf(u)); }
  @Get('entries') @RequirePerms('ledger-log:view', 'ledger-settle:view')
  entries(@CurrentUser() u: AuthUser, @Query() q: any) { return this.svc.entries(factoryOf(u), q, seesMoney(u)); }
  @Post('entries') @RequirePerms('ledger-entry:manage', 'ledger-settle:manage')
  async create(@CurrentUser() u: AuthUser, @Body() dto: EntryDto) {
    if (dto.type !== 'PAY' && !u.permissions.includes('ledger-entry:manage')) throw new ForbiddenException('没有权限录入库存');
    return { id: (await this.svc.createEntry(u, dto)).id };
  }
  @Post('entries/:id/void') @RequirePerms('ledger-log:manage')
  void(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.svc.voidEntry(u, id); }

  @Post('clients') @RequirePerms('ledger-setup:manage')
  addClient(@CurrentUser() u: AuthUser, @Body() dto: ClientDto) { return this.svc.saveClient(factoryOf(u), null, dto.name); }
  @Put('clients/:id') @RequirePerms('ledger-setup:manage')
  renameClient(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ClientDto) { return this.svc.saveClient(factoryOf(u), id, dto.name); }
  @Post('skus/generate') @RequirePerms('ledger-setup:manage')
  generate(@CurrentUser() u: AuthUser, @Body() dto: GenerateDto) { return this.svc.generate(factoryOf(u), dto); }
  @Put('skus/price') @RequirePerms('ledger-setup:manage')
  setPrice(@CurrentUser() u: AuthUser, @Body() dto: PriceDto) { return this.svc.setPrice(factoryOf(u), dto); }
  @Post('skus/archive') @RequirePerms('ledger-setup:manage')
  archive(@CurrentUser() u: AuthUser, @Body() dto: IdsDto) { return this.svc.archive(factoryOf(u), dto.ids); }
}

@Module({ controllers: [LedgerController], providers: [LedgerService] })
export class LedgerModule {}
