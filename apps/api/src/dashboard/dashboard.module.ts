import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthUser, CurrentUser } from '../common/current-user.js';
import { PrismaService } from '../common/prisma.service.js';

const startOfDay = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400e3);

@Injectable()
export class DashboardService {
  constructor(private prisma: PrismaService) {}

  async stats(u: AuthUser) {
    const today = startOfDay();
    const yesterday = addDays(today, -1);
    const week = addDays(today, -((today.getDay() + 6) % 7)); // 本周一
    const now = new Date();
    const base: Prisma.OrderWhereInput =
      u.accountType === 'MERCHANT' ? { merchantId: u.merchantId! } : u.accountType === 'FACTORY' ? { factoryId: u.factoryId! } : {};
    const count = (w: Prisma.OrderWhereInput) => this.prisma.order.count({ where: { AND: [base, w] } });
    const paid = async (from: Date, to: Date) => {
      const r = await this.prisma.order.aggregate({ where: { AND: [base, { paidAt: { gte: from, lt: to } }, { status: { not: 'CANCELLED' } }] }, _sum: { amount: true }, _count: true });
      const pcs = await this.prisma.orderItem.aggregate({ where: { order: { AND: [base, { paidAt: { gte: from, lt: to } }, { status: { not: 'CANCELLED' } }] } }, _sum: { quantity: true } });
      return { amount: Number(r._sum.amount ?? 0), orders: r._count, pieces: pcs._sum.quantity ?? 0 };
    };
    const active: Prisma.OrderWhereInput = { status: { in: ['PENDING_CONFIRM', 'IN_PRODUCTION'] } };
    const [pendingPayment, pendingAssign, pendingConfirm, inProduction, onHold, overdue, dueSoon] = await Promise.all([
      count({ status: 'PENDING_PAYMENT' }), count({ status: 'PENDING_ASSIGN' }), count({ status: 'PENDING_CONFIRM' }), count({ status: 'IN_PRODUCTION' }),
      count({ status: 'ON_HOLD' }), count({ ...active, dueAt: { lt: now } }), count({ ...active, dueAt: { gte: now, lt: new Date(now.getTime() + 24 * 3600e3) } }),
    ]);
    const [todayPaid, yesterdayPaid, weekPaid] = await Promise.all([paid(today, addDays(today, 1)), paid(yesterday, today), paid(week, addDays(today, 1))]);
    // 发货件数（工厂看）
    const shipped = (from: Date, to: Date) =>
      this.prisma.produceItem.count({ where: { status: 'SHIPPED', shippedAt: { gte: from, lt: to }, ...(u.accountType === 'FACTORY' ? { factoryId: u.factoryId! } : {}), ...(u.accountType === 'MERCHANT' ? { order: { merchantId: u.merchantId! } } : {}) } });
    const [shippedToday, shippedYesterday] = await Promise.all([shipped(today, addDays(today, 1)), shipped(yesterday, today)]);
    // 近 7 天趋势
    const trend = [];
    for (let i = 6; i >= 0; i--) {
      const d = addDays(today, -i);
      const p = await paid(d, addDays(d, 1));
      trend.push({ date: `${d.getMonth() + 1}-${d.getDate()}`, ...p, shipped: await shipped(d, addDays(d, 1)) });
    }
    const extra =
      u.accountType === 'MERCHANT'
        ? { balance: Number((await this.prisma.merchant.findUnique({ where: { id: u.merchantId! } }))?.balance ?? 0), shops: await this.prisma.shop.count({ where: { merchantId: u.merchantId! } }) }
        : u.accountType === 'FACTORY'
          ? { needPlan: await this.prisma.produceItem.count({ where: { factoryId: u.factoryId!, status: 'NEED_PLAN', onHold: false } }) }
          : { merchants: await this.prisma.merchant.count(), shops: await this.prisma.shop.count() };
    return { pendingPayment, pendingAssign, pendingConfirm, inProduction, onHold, overdue, dueSoon, todayPaid, yesterdayPaid, weekPaid, shippedToday, shippedYesterday, trend, ...extra };
  }
}

@Controller('dashboard')
export class DashboardController {
  constructor(private svc: DashboardService) {}
  @Get() stats(@CurrentUser() u: AuthUser) { return this.svc.stats(u); }
}

@Module({ controllers: [DashboardController], providers: [DashboardService] })
export class DashboardModule {}
