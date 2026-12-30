import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

/**
 * 把原来「POD 库存台账」页面里的客户和 SKU 导入某个工厂（2026-12-30 时台账里没有任何出入库流水）。
 * 用法：pnpm --filter api exec tsx prisma/import-ledger.ts [工厂id]，只有一个工厂时可以不填。重复运行不会重复导入。
 */
const CLIENTS = ['大客户', '散客A', '散客B'];
const STYLES = ['T恤', '卫衣'];
const COLORS = ['黑', '白', '灰'];
const SIZES = ['S', 'M', 'L', 'XL', '2XL', '3XL'];

const prisma = new PrismaClient();
async function main() {
  const factories = await prisma.factory.findMany({ select: { id: true, name: true }, orderBy: { id: 'asc' } });
  const id = process.argv[2] ? +process.argv[2] : factories.length === 1 ? factories[0].id : 0;
  const factory = factories.find((f) => f.id === id);
  if (!factory) throw new Error(`请指定工厂 id：${factories.map((f) => `${f.id}=${f.name}`).join('，')}`);
  const c = await prisma.stockClient.createMany({ data: CLIENTS.map((name, i) => ({ factoryId: id, name, sort: i + 1 })), skipDuplicates: true });
  const s = await prisma.stockSku.createMany({
    data: STYLES.flatMap((style) => COLORS.flatMap((color) => SIZES.map((size) => ({ factoryId: id, style, color, size })))),
    skipDuplicates: true,
  });
  console.log(`${factory.name}：新增 ${c.count} 个客户、${s.count} 个 SKU`);
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
