import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();
const pwd = (p: string) => bcrypt.hash(p, 10);

/** 演示数据：一个平台管理员、一个工厂、一个商户，各带管理员和一个普通角色 */
async function main() {
  if (await prisma.user.count()) {
    console.log('已有数据，跳过 seed');
    return;
  }
  const platformAdmin = await prisma.role.create({ data: { name: '超级管理员', accountType: 'PLATFORM', isAdmin: true, permissions: [] } });
  await prisma.user.create({ data: { username: 'admin', nickname: '平台管理员', accountType: 'PLATFORM', passwordHash: await pwd('admin123'), roles: { connect: { id: platformAdmin.id } } } });

  const factory = await prisma.factory.create({ data: { name: '演示工厂', country: 'CA' } });
  const fAdmin = await prisma.role.create({ data: { name: '管理员', accountType: 'FACTORY', factoryId: factory.id, isAdmin: true, permissions: [] } });
  await prisma.role.create({ data: { name: '发货员', accountType: 'FACTORY', factoryId: factory.id, permissions: ['scan-ship:view', 'scan-ship:manage', 'scan-multi:view', 'scan-multi:manage', 'processing:view'] } });
  await prisma.user.create({ data: { username: 'factory', nickname: '工厂管理员', accountType: 'FACTORY', factoryId: factory.id, passwordHash: await pwd('factory123'), roles: { connect: { id: fAdmin.id } } } });

  const merchant = await prisma.merchant.create({ data: { name: '演示商户' } });
  const mAdmin = await prisma.role.create({ data: { name: '管理员', accountType: 'MERCHANT', merchantId: merchant.id, isAdmin: true, permissions: [] } });
  await prisma.role.create({ data: { name: '设计师', accountType: 'MERCHANT', merchantId: merchant.id, permissions: ['choose-product:view', 'designer:view', 'designer:manage', 'my-art:view', 'my-art:manage', 'my-product:view'] } });
  await prisma.user.create({ data: { username: 'merchant', nickname: '商户管理员', accountType: 'MERCHANT', merchantId: merchant.id, passwordHash: await pwd('merchant123'), roles: { connect: { id: mAdmin.id } } } });

  console.log('seed 完成：admin/admin123，factory/factory123，merchant/merchant123');
}

main().finally(() => prisma.$disconnect());
