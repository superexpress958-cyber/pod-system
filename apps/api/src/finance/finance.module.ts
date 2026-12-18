import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Module, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { IsIn, IsNumber, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser, RequirePerms } from '../common/current-user.js';
import { PrismaService } from '../common/prisma.service.js';

class RechargeDto {
  @IsNumber() amount: number; // 正数充值，负数扣减（调整）
  @IsIn(['RECHARGE', 'ADJUST']) type: 'RECHARGE' | 'ADJUST';
  @IsOptional() @IsString() remark?: string;
}

export const TX_LABEL: Record<string, string> = { RECHARGE: '充值', PAYMENT: '订单付款', REFUND: '取消退款', ADJUST: '余额调整' };

@Injectable()
export class FinanceService {
  constructor(private prisma: PrismaService) {}

  async list(u: AuthUser, q: any) {
    if (u.accountType === 'FACTORY') throw new ForbiddenException();
    const where: Prisma.MerchantTransactionWhereInput = {
      merchantId: u.accountType === 'MERCHANT' ? u.merchantId! : q.merchantId ? +q.merchantId : undefined,
      type: q.type || undefined,
      ...(q.from || q.to ? { createdAt: { gte: q.from ? new Date(q.from) : undefined, lte: q.to ? new Date(q.to + 'T23:59:59') : undefined } } : {}),
    };
    const page = Math.max(1, +q.page || 1);
    const pageSize = Math.min(100, +q.pageSize || 20);
    const [total, items, balance] = await Promise.all([
      this.prisma.merchantTransaction.count({ where }),
      this.prisma.merchantTransaction.findMany({ where, include: { merchant: { select: { name: true } } }, orderBy: { id: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      u.accountType === 'MERCHANT' ? this.prisma.merchant.findUnique({ where: { id: u.merchantId! }, select: { balance: true } }) : null,
    ]);
    return { total, items, balance: balance?.balance ?? null, typeLabels: TX_LABEL };
  }

  /** 平台给商户充值 / 调整余额（线下收款后由平台录入） */
  async recharge(u: AuthUser, merchantId: number, dto: RechargeDto) {
    if (u.accountType !== 'PLATFORM') throw new ForbiddenException('只有平台可以充值');
    if (!dto.amount) throw new BadRequestException('金额不能为 0');
    if (dto.type === 'RECHARGE' && dto.amount < 0) throw new BadRequestException('充值金额必须大于 0');
    return this.prisma.$transaction(async (tx) => {
      if (dto.amount < 0) {
        const r = await tx.merchant.updateMany({ where: { id: merchantId, balance: { gte: -dto.amount } }, data: { balance: { increment: dto.amount } } });
        if (!r.count) throw new BadRequestException('商户余额不足以扣减');
      } else {
        await tx.merchant.update({ where: { id: merchantId }, data: { balance: { increment: dto.amount } } });
      }
      const m = await tx.merchant.findUniqueOrThrow({ where: { id: merchantId } });
      return tx.merchantTransaction.create({
        data: { merchantId, type: dto.type, amount: dto.amount, balanceAfter: m.balance, remark: dto.remark, operatorId: u.id },
      });
    });
  }
}

@Controller()
export class FinanceController {
  constructor(private svc: FinanceService) {}

  @Get('transactions') @RequirePerms('merchant-tx:view', 'bills:view')
  list(@CurrentUser() u: AuthUser, @Query() q: any) { return this.svc.list(u, q); }
  @Post('merchants/:id/recharge') @RequirePerms('merchant-tx:manage', 'merchants:manage')
  recharge(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: RechargeDto) { return this.svc.recharge(u, id, dto); }
}

@Module({ controllers: [FinanceController], providers: [FinanceService] })
export class FinanceModule {}
