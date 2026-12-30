import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FACTORY_ROLES } from '../src/piecework/claim-helpers.js';

const prisma = new PrismaClient();
const pwd = (p: string) => bcrypt.hash(p, 10);

/** 演示数据：一个平台管理员、一个工厂、一个商户，各带管理员和一个普通角色 */
async function main() {
  await seedUsers();
  await seedProducts();
}

async function seedUsers() {
  if (await prisma.user.count()) {
    console.log('已有账号，跳过账号 seed');
    return;
  }
  const platformAdmin = await prisma.role.create({ data: { name: '超级管理员', accountType: 'PLATFORM', isAdmin: true, permissions: [] } });
  await prisma.user.create({ data: { username: 'admin', nickname: '平台管理员', accountType: 'PLATFORM', passwordHash: await pwd('admin123'), roles: { connect: { id: platformAdmin.id } } } });

  const factory = await prisma.factory.create({ data: { name: '演示工厂', country: 'CA' } });
  const fAdmin = await prisma.role.create({ data: { name: '管理员', accountType: 'FACTORY', factoryId: factory.id, isAdmin: true, permissions: [] } });
  await prisma.role.create({ data: { name: '发货员', accountType: 'FACTORY', factoryId: factory.id, permissions: ['scan-ship:view', 'scan-ship:manage', 'scan-multi:view', 'scan-multi:manage', 'processing:view'] } });
  await prisma.role.createMany({ data: FACTORY_ROLES.map((r) => ({ ...r, factoryId: factory.id })) });
  await prisma.user.create({ data: { username: 'factory', nickname: '工厂管理员', accountType: 'FACTORY', factoryId: factory.id, passwordHash: await pwd('factory123'), roles: { connect: { id: fAdmin.id } } } });

  const merchant = await prisma.merchant.create({ data: { name: '演示商户' } });
  const mAdmin = await prisma.role.create({ data: { name: '管理员', accountType: 'MERCHANT', merchantId: merchant.id, isAdmin: true, permissions: [] } });
  await prisma.role.create({ data: { name: '设计师', accountType: 'MERCHANT', merchantId: merchant.id, permissions: ['choose-product:view', 'designer:view', 'designer:manage', 'my-art:view', 'my-art:manage', 'my-product:view'] } });
  await prisma.user.create({ data: { username: 'merchant', nickname: '商户管理员', accountType: 'MERCHANT', merchantId: merchant.id, passwordHash: await pwd('merchant123'), roles: { connect: { id: mAdmin.id } } } });

  console.log('seed 完成：admin/admin123，factory/factory123，merchant/merchant123');
}

/** 把演示底图复制到上传目录，返回访问 URL */
function asset(file: string) {
  const here = dirname(fileURLToPath(import.meta.url));
  const dir = join(resolve(process.env.UPLOAD_DIR ?? 'uploads'), 'seed00');
  mkdirSync(dir, { recursive: true });
  copyFileSync(join(here, 'seed-assets', file), join(dir, file));
  return `/api/files/seed00/${file}`;
}

/** 演示产品：短袖T恤（正反面）、11oz 马克杯 */
async function seedProducts() {
  if (await prisma.productTemplate.count()) {
    console.log('已有产品，跳过产品 seed');
    return;
  }
  const tee = await prisma.category.create({ data: { name: '成人T恤', sort: 1 } });
  const home = await prisma.category.create({ data: { name: '家居用品', sort: 2 } });
  const front = asset('tshirt-front.png');
  const back = asset('tshirt-back.png');
  const mug = asset('mug.png');

  const teeColors = [
    { name: 'White', hex: '#ffffff' }, { name: 'Black', hex: '#222222' }, { name: 'Red', hex: '#c62828' },
    { name: 'Navy', hex: '#1f2a44' }, { name: 'Sport Grey', hex: '#9e9e9e' }, { name: 'Light Pink', hex: '#f8bbd0' },
  ];
  const teeSizes = ['S', 'M', 'L', 'XL', 'XXL', 'XXXL'];
  await prisma.productTemplate.create({
    data: {
      code: 'TS-001', name: '【双面印刷】短袖T恤', enName: 'Short Sleeve T-Shirt', categoryId: tee.id, mainImage: front,
      material: '棉', weightGrams: 180, process: 'DTF', leadTimeHours: 48, published: true, tags: ['热卖'],
      description: '设计区域 31x39 cm，建议上传 300 DPI 透明背景 PNG。',
      colors: { create: teeColors.map((c, i) => ({ ...c, sort: i })) },
      sizes: { create: teeSizes.map((name, i) => ({ name, sort: i })) },
      variants: {
        create: teeColors.flatMap((c) => teeSizes.map((s) => ({
          colorName: c.name, sizeName: s, sku: `TS-001-${c.name.replace(/\s/g, '').toUpperCase()}-${s}`,
          price: ['XXL', 'XXXL'].includes(s) ? 28 : 25,
        }))),
      },
      surfaces: {
        create: [
          { name: 'A面（正面）', mockupImage: front, areaX: 280, areaY: 190, areaW: 240, areaH: 302, printWidthCm: 31, printHeightCm: 39, dpi: 150, sort: 0 },
          { name: 'B面（背面）', mockupImage: back, areaX: 280, areaY: 170, areaW: 240, areaH: 302, printWidthCm: 31, printHeightCm: 39, dpi: 150, sort: 1 },
        ],
      },
    },
  });
  await prisma.productTemplate.create({
    data: {
      code: 'MUG-11', name: '【整片印刷】11oz马克杯', enName: '11oz Mug', categoryId: home.id, mainImage: mug,
      material: '陶瓷', weightGrams: 350, process: '热转印', leadTimeHours: 48, published: true, tags: ['新品'],
      colors: { create: [{ name: 'White', hex: '#ffffff', sort: 0 }] },
      sizes: { create: [{ name: 'One Size', sort: 0 }] },
      variants: { create: [{ colorName: 'White', sizeName: 'One Size', sku: 'MUG-11-WHITE', price: 22 }] },
      surfaces: { create: [{ name: '整面', mockupImage: mug, areaX: 190, areaY: 280, areaW: 400, areaH: 162, printWidthCm: 22, printHeightCm: 8.9, dpi: 200, sort: 0 }] },
    },
  });
  console.log('产品 seed 完成：短袖T恤、11oz马克杯');
}

main().finally(() => prisma.$disconnect());
