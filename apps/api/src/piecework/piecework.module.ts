import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { AuthUser, CurrentUser, RequirePerms } from '../common/current-user.js';
import { PrismaService } from '../common/prisma.service.js';
import { dayOf, syncPending } from './claim-helpers.js';
import { dailyWages, ruleOn, sumMoney, type PriceTier } from './wage.js';
import { normSize, parseClaim } from './parse-claim.js';

const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

class ClaimDto {
  @IsInt() processId: number;
  @IsInt() planId: number;
  @IsInt() templateId: number;
  @IsString() colorName: string;
  @IsString() sizeName: string;
  /** 不填 = 整批（剩下的全部） */
  @IsOptional() @IsInt() @Min(1) @Max(100000) quantity?: number;
}
class ParseDto { @IsString() @MaxLength(200) text: string; }
class ReleaseDto { @IsOptional() @IsInt() @Min(1) quantity?: number; }
class ProcessDto {
  @trim() @IsString() @IsNotEmpty({ message: '请填写工种名称' }) @MaxLength(20) name: string;
  @IsOptional() @IsInt() sort?: number;
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsArray() @IsInt({ each: true }) excludedTemplateIds?: number[];
}
class TierDto {
  @IsInt() @Min(1) @Max(1000000) over: number;
  @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) @Max(10000) add: number;
}
class PriceDto {
  @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) @Max(10000) basePrice: number;
  @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => TierDto) tiers: TierDto[];
}
class StatsQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
}

interface Group { planId: number; planName: string; batchNo: string; templateId: number; productName: string; colorName: string; sizeName: string; previewUrl: string | null; total: number; remaining: number; dueAt: Date | null }

const DEFAULT_PROCESSES = ['打印', '压烫', '分拣', '打包'];
const CLAIM_INCLUDE = { process: { select: { name: true } }, user: { select: { id: true, username: true, nickname: true } } } satisfies Prisma.WorkClaimInclude;

function factoryOf(u: AuthUser) {
  if (u.accountType !== 'FACTORY' || !u.factoryId) throw new ForbiddenException('只有工厂账号可以使用计件');
  return u.factoryId;
}

@Injectable()
export class PieceworkService {
  constructor(private prisma: PrismaService) {}

  // ---------------- 工种 ----------------
  async processes(fid: number, enabledOnly = false) {
    if (!(await this.prisma.workProcess.count({ where: { factoryId: fid } }))) {
      await this.prisma.workProcess.createMany({ data: DEFAULT_PROCESSES.map((name, sort) => ({ factoryId: fid, name, sort })), skipDuplicates: true });
    }
    return this.prisma.workProcess.findMany({ where: { factoryId: fid, enabled: enabledOnly ? true : undefined }, orderBy: [{ sort: 'asc' }, { id: 'asc' }] });
  }

  async saveProcess(fid: number, id: number | null, dto: ProcessDto) {
    if (id && !(await this.prisma.workProcess.findFirst({ where: { id, factoryId: fid } }))) throw new NotFoundException('工种不存在');
    if (await this.prisma.workProcess.findFirst({ where: { factoryId: fid, name: dto.name, id: id ? { not: id } : undefined } })) throw new BadRequestException('已经有同名的工种');
    const data = { name: dto.name, sort: dto.sort, enabled: dto.enabled, excludedTemplateIds: dto.excludedTemplateIds };
    return id ? this.prisma.workProcess.update({ where: { id }, data }) : this.prisma.workProcess.create({ data: { ...data, factoryId: fid } });
  }

  // ---------------- 工价 ----------------
  private async priceRules(fid: number) {
    const rows = await this.prisma.workPrice.findMany({ where: { process: { factoryId: fid } } });
    return rows.map((r) => ({ processId: r.processId, effectiveFrom: r.effectiveFrom, basePrice: Number(r.basePrice), tiers: r.tiers as unknown as PriceTier[] }));
  }

  /** 工种设置页：每个工种带当前工价 */
  async processesWithPrice(fid: number) {
    const processes = await this.processes(fid);
    const rules = await this.priceRules(fid);
    const templates = await this.prisma.productTemplate.findMany({ select: { id: true, code: true, name: true }, orderBy: { id: 'asc' } });
    return { templates, processes: processes.map((p) => ({ ...p, price: ruleOn(rules.filter((r) => r.processId === p.id), dayOf()) ?? null })) };
  }

  /** 改工价：从今天起生效（含今天已经做的），以前的日子不变 */
  async setPrice(fid: number, processId: number, dto: PriceDto) {
    if (!(await this.prisma.workProcess.findFirst({ where: { id: processId, factoryId: fid } }))) throw new NotFoundException('工种不存在');
    if (new Set(dto.tiers.map((t) => t.over)).size !== dto.tiers.length) throw new BadRequestException('分档的件数不能重复');
    const tiers = [...dto.tiers].sort((a, b) => a.over - b.over).map(({ over, add }) => ({ over, add }));
    const effectiveFrom = dayOf();
    const data = { basePrice: dto.basePrice, tiers };
    await this.prisma.workPrice.upsert({ where: { processId_effectiveFrom: { processId, effectiveFrom } }, update: data, create: { processId, effectiveFrom, ...data } });
    return { ok: true };
  }

  // ---------------- 可认领的活 ----------------
  /** 生产中计划里的件，按 计划 + 产品 + 颜色 + 尺码 分组；remaining = 这道工种还没人认领的件数 */
  private groups(fid: number, processId: number) {
    return this.prisma.$queryRaw<Group[]>`
      SELECT p.id AS "planId", p.name AS "planName", p."batchNo", oi."templateId", min(oi."productName") AS "productName",
             oi."colorName", oi."sizeName", min(oi."previewUrl") AS "previewUrl",
             count(*)::int AS total, (count(*) FILTER (WHERE ci.id IS NULL))::int AS remaining, min(o."dueAt") AS "dueAt"
      FROM "ProduceItem" pi
      JOIN "ProductionPlan" p ON p.id = pi."planId"
      JOIN "OrderItem" oi ON oi.id = pi."orderItemId"
      JOIN "Order" o ON o.id = pi."orderId"
      LEFT JOIN "WorkClaimItem" ci ON ci."produceItemId" = pi.id AND ci."processId" = ${processId}
      WHERE pi."factoryId" = ${fid} AND pi.status = 'IN_PLAN' AND NOT pi."onHold"
        AND NOT EXISTS (SELECT 1 FROM "WorkProcess" wp WHERE wp.id = ${processId} AND oi."templateId" = ANY(wp."excludedTemplateIds"))
      GROUP BY p.id, oi."templateId", oi."colorName", oi."sizeName"
      ORDER BY min(o."dueAt") NULLS LAST, p.id, oi."templateId", oi."colorName", oi."sizeName"`;
  }

  /** 谁正拿着哪些活（未完成），给列表显示“已被某某认领” */
  private async holders(fid: number, processId: number) {
    return this.prisma.$queryRaw<{ planId: number; templateId: number; colorName: string; sizeName: string; name: string; quantity: number; status: string }[]>`
      SELECT pi."planId", oi."templateId", oi."colorName", oi."sizeName", COALESCE(NULLIF(u.nickname, ''), u.username) AS name, c.status::text AS status, count(*)::int AS quantity
      FROM "WorkClaimItem" ci
      JOIN "WorkClaim" c ON c.id = ci."claimId"
      JOIN "User" u ON u.id = c."userId"
      JOIN "ProduceItem" pi ON pi.id = ci."produceItemId"
      JOIN "OrderItem" oi ON oi.id = pi."orderItemId"
      WHERE ci."processId" = ${processId} AND pi."factoryId" = ${fid} AND pi.status = 'IN_PLAN' AND NOT pi."onHold"
      GROUP BY 1, 2, 3, 4, u.id, c.status`;
  }

  async available(fid: number, processId: number) {
    const [groups, holders] = await Promise.all([this.groups(fid, processId), this.holders(fid, processId)]);
    return groups.map((g) => ({
      ...g,
      holders: holders
        .filter((h) => h.planId === g.planId && h.templateId === g.templateId && h.colorName === g.colorName && h.sizeName === g.sizeName)
        .map((h) => ({ name: h.name, quantity: h.quantity, done: h.status === 'DONE' })),
    }));
  }

  /** 解析一句话并找出对应的活；只做匹配，不直接认领，由员工点确认 */
  async parse(fid: number, text: string) {
    const processes = await this.processes(fid, true);
    const all = await this.groups(fid, 0);
    const parsed = parseClaim(text, { processes, colors: all.map((g) => g.colorName), sizes: [...new Set(all.map((g) => g.sizeName))] });
    const understood = !!(parsed.colors.length || parsed.size);
    const matches = parsed.processId && understood
      ? (await this.available(fid, parsed.processId)).filter((g) =>
          g.remaining > 0 && (!parsed.colors.length || parsed.colors.includes(g.colorName)) && (!parsed.size || normSize(g.sizeName) === normSize(parsed.size)))
      : [];
    return { ...parsed, matches };
  }

  // ---------------- 认领 / 完成 / 退回 ----------------
  /**
   * 认领。同一工厂同一工种的认领排队执行（advisory lock），再加上数据库唯一约束，
   * 两个人同时点也不会拿到同一件；件数不够时整单拒绝，不会悄悄少给。
   */
  async claim(u: AuthUser, dto: ClaimDto) {
    const fid = factoryOf(u);
    const process = await this.prisma.workProcess.findFirst({ where: { id: dto.processId, factoryId: fid, enabled: true } });
    if (!process) throw new BadRequestException('工种不存在或已停用');
    if (process.excludedTemplateIds.includes(dto.templateId)) throw new BadRequestException(`这个产品不需要${process.name}`);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${process.id}::int, 7001::int)`;
      const free = await tx.$queryRaw<{ id: number; productName: string; planName: string }[]>`
        SELECT pi.id, oi."productName", p.name AS "planName"
        FROM "ProduceItem" pi
        JOIN "ProductionPlan" p ON p.id = pi."planId"
        JOIN "OrderItem" oi ON oi.id = pi."orderItemId"
        JOIN "Order" o ON o.id = pi."orderId"
        WHERE pi."factoryId" = ${fid} AND pi."planId" = ${dto.planId} AND pi.status = 'IN_PLAN' AND NOT pi."onHold"
          AND oi."templateId" = ${dto.templateId} AND oi."colorName" = ${dto.colorName} AND oi."sizeName" = ${dto.sizeName}
          AND NOT EXISTS (SELECT 1 FROM "WorkClaimItem" ci WHERE ci."produceItemId" = pi.id AND ci."processId" = ${process.id})
        ORDER BY o."dueAt" NULLS LAST, pi.id
        FOR UPDATE OF pi`;
      if (!free.length) throw new BadRequestException('这批活已经被别人认领完了');
      if (dto.quantity && dto.quantity > free.length) throw new BadRequestException(`只剩 ${free.length} 件可以认领`);
      const picked = free.slice(0, dto.quantity ?? free.length);
      return tx.workClaim.create({
        data: {
          factoryId: fid, userId: u.id, processId: process.id, quantity: picked.length,
          planName: picked[0].planName, productName: picked[0].productName, colorName: dto.colorName, sizeName: dto.sizeName,
          items: { create: picked.map((i) => ({ produceItemId: i.id, processId: process.id })) },
        },
        include: CLAIM_INCLUDE,
      });
    });
  }

  /** 锁住一条认领再操作，防止重复点击；员工只能动自己的，manager 可以动本工厂所有人的 */
  private async lockClaim(tx: Prisma.TransactionClient, u: AuthUser, id: number, manager = false) {
    await tx.$queryRaw`SELECT id FROM "WorkClaim" WHERE id = ${id} FOR UPDATE`;
    const c = await tx.workClaim.findFirst({ where: { id, factoryId: factoryOf(u), userId: manager ? undefined : u.id } });
    if (!c) throw new NotFoundException('认领记录不存在');
    return c;
  }

  /** 完成确认：计入当天该工种的件数 */
  complete(u: AuthUser, id: number) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.lockClaim(tx, u, id);
      if (c.status === 'DONE') throw new BadRequestException('这条已经确认完成了');
      const now = new Date();
      return tx.workClaim.update({ where: { id }, data: { status: 'DONE', doneAt: now, workDate: dayOf(now) }, include: CLAIM_INCLUDE });
    });
  }

  /** 退回：全部或一部分没做的件放回去，别人可以再认领 */
  release(u: AuthUser, id: number, quantity: number | undefined, manager = false) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.lockClaim(tx, u, id, manager);
      if (c.status !== 'PENDING') throw new BadRequestException('已经确认完成的不能退回');
      const items = await tx.workClaimItem.findMany({ where: { claimId: id }, orderBy: { id: 'desc' } });
      if (quantity && quantity > items.length) throw new BadRequestException(`这条只有 ${items.length} 件`);
      const back = items.slice(0, quantity ?? items.length);
      await tx.workClaimItem.deleteMany({ where: { id: { in: back.map((i) => i.id) } } });
      await syncPending(tx, [id]);
      return { released: back.length, left: items.length - back.length };
    });
  }

  /** 撤销完成（管理）：点错了，改回未完成，从当天件数里扣掉 */
  reopen(u: AuthUser, id: number) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.lockClaim(tx, u, id, true);
      if (c.status !== 'DONE') throw new BadRequestException('这条还没有确认完成');
      await tx.workClaim.update({ where: { id }, data: { status: 'PENDING', doneAt: null, workDate: null } });
      await syncPending(tx, [id]);
      return { ok: true };
    });
  }

  // ---------------- 我的计件 / 统计 ----------------
  /** 员工自己的：未完成的认领 + 某段日期的完成记录、单价和应得工钱（默认今天） */
  async mine(u: AuthUser, q: StatsQuery) {
    const fid = factoryOf(u);
    const today = dayOf();
    const from = q.from ?? today;
    const to = q.to ?? from;
    const [processes, rules, pending, done] = await Promise.all([
      this.processes(fid),
      this.priceRules(fid),
      this.prisma.workClaim.findMany({ where: { factoryId: fid, userId: u.id, status: 'PENDING' }, include: CLAIM_INCLUDE, orderBy: { id: 'desc' } }),
      this.prisma.workClaim.findMany({ where: { factoryId: fid, userId: u.id, status: 'DONE', workDate: { gte: from, lte: to } }, include: CLAIM_INCLUDE, orderBy: { doneAt: 'desc' } }),
    ]);
    const nameOf = (id: number) => processes.find((p) => p.id === id)?.name ?? '';
    const days = dailyWages(done, rules).map((d) => ({ ...d, processName: nameOf(d.processId) })).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : a.processId - b.processId));
    const prices = processes.filter((p) => p.enabled).map((p) => {
      const rule = ruleOn(rules.filter((r) => r.processId === p.id), today);
      return { processId: p.id, name: p.name, rule: rule ? { basePrice: rule.basePrice, tiers: rule.tiers } : null };
    });
    return { today, from, to, pending, done, days, prices, quantity: days.reduce((n, d) => n + d.quantity, 0), wage: sumMoney(days.map((d) => d.wage)), unpriced: days.some((d) => d.wage === null) };
  }

  async stats(fid: number, q: StatsQuery, showWage: boolean) {
    const from = q.from ?? dayOf();
    const to = q.to ?? from;
    const [processes, rules, done, pending] = await Promise.all([
      this.processes(fid),
      this.priceRules(fid),
      this.prisma.workClaim.findMany({ where: { factoryId: fid, status: 'DONE', workDate: { gte: from, lte: to } }, include: CLAIM_INCLUDE, orderBy: { doneAt: 'desc' } }),
      this.prisma.workClaim.findMany({ where: { factoryId: fid, status: 'PENDING' }, include: CLAIM_INCLUDE, orderBy: { claimedAt: 'asc' } }),
    ]);
    const workers = new Map<number, { userId: number; name: string; byProcess: Record<number, number>; total: number; pending: number; wage: number; unpriced: boolean }>();
    const row = (c: (typeof done)[number]) => {
      let w = workers.get(c.userId);
      if (!w) workers.set(c.userId, (w = { userId: c.userId, name: c.user.nickname || c.user.username, byProcess: {}, total: 0, pending: 0, wage: 0, unpriced: false }));
      return w;
    };
    for (const c of done) {
      const w = row(c);
      w.byProcess[c.processId] = (w.byProcess[c.processId] ?? 0) + c.quantity;
      w.total += c.quantity;
    }
    for (const d of dailyWages(done, rules)) {
      const w = workers.get(d.userId)!;
      if (d.wage === null) w.unpriced = true;
      else w.wage = sumMoney([w.wage, d.wage]);
    }
    for (const c of pending) row(c).pending += c.quantity;
    const used = new Set(done.map((c) => c.processId));
    return { from, to, processes: processes.filter((p) => p.enabled || used.has(p.id)), showWage, workers: [...workers.values()].sort((a, b) => b.total - a.total).map((w) => (showWage ? w : { ...w, wage: undefined, unpriced: undefined })), done, pending };
  }
}

@Controller('piecework')
export class PieceworkController {
  constructor(private svc: PieceworkService) {}

  @Get('processes') @RequirePerms('work-claim:view', 'work-process:view')
  processes(@CurrentUser() u: AuthUser, @Query('enabled') enabled?: string) { return this.svc.processes(factoryOf(u), enabled === 'true'); }
  @Post('processes') @RequirePerms('work-process:manage')
  createProcess(@CurrentUser() u: AuthUser, @Body() dto: ProcessDto) { return this.svc.saveProcess(factoryOf(u), null, dto); }
  @Put('processes/:id') @RequirePerms('work-process:manage')
  updateProcess(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ProcessDto) { return this.svc.saveProcess(factoryOf(u), id, dto); }

  @Get('settings') @RequirePerms('work-process:view')
  settings(@CurrentUser() u: AuthUser) { return this.svc.processesWithPrice(factoryOf(u)); }
  @Put('processes/:id/price') @RequirePerms('work-process:manage')
  setPrice(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: PriceDto) { return this.svc.setPrice(factoryOf(u), id, dto); }

  @Get('available') @RequirePerms('work-claim:view')
  available(@CurrentUser() u: AuthUser, @Query('processId', ParseIntPipe) processId: number) { return this.svc.available(factoryOf(u), processId); }
  @Post('parse') @RequirePerms('work-claim:view')
  parse(@CurrentUser() u: AuthUser, @Body() dto: ParseDto) { return this.svc.parse(factoryOf(u), dto.text); }
  @Get('mine') @RequirePerms('work-claim:view')
  mine(@CurrentUser() u: AuthUser, @Query() q: StatsQuery) { return this.svc.mine(u, q); }
  @Post('claims') @RequirePerms('work-claim:manage')
  claim(@CurrentUser() u: AuthUser, @Body() dto: ClaimDto) { return this.svc.claim(u, dto); }
  @Post('claims/:id/complete') @RequirePerms('work-claim:manage')
  complete(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.svc.complete(u, id); }
  @Post('claims/:id/release') @RequirePerms('work-claim:manage')
  release(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ReleaseDto) { return this.svc.release(u, id, dto.quantity); }

  @Get('stats') @RequirePerms('work-stats:view')
  stats(@CurrentUser() u: AuthUser, @Query() q: StatsQuery) { return this.svc.stats(factoryOf(u), q, u.permissions.includes('work-process:view')); }
  @Post('stats/claims/:id/release') @RequirePerms('work-stats:manage')
  releaseAny(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.svc.release(u, id, undefined, true); }
  @Post('stats/claims/:id/reopen') @RequirePerms('work-stats:manage')
  reopen(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.svc.reopen(u, id); }
}

@Module({ controllers: [PieceworkController], providers: [PieceworkService] })
export class PieceworkModule {}
