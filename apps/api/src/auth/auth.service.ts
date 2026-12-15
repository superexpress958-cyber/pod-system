import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { AuthUser } from '../common/current-user.js';
import { menusFor, permissionsFor } from '../common/menus.js';
import { PrismaService } from '../common/prisma.service.js';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
  ) {}

  async login(username: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { username } });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new UnauthorizedException('账号或密码错误');
    }
    if (!user.enabled) throw new UnauthorizedException('账号已停用');
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return { token: await this.jwt.signAsync({ sub: user.id }) };
  }

  async loadAuthUser(id: number): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { roles: true, factory: true, merchant: true },
    });
    if (!user || !user.enabled) throw new UnauthorizedException('账号不存在或已停用');
    if (user.factory && !user.factory.enabled) throw new UnauthorizedException('所属工厂已停用');
    if (user.merchant && !user.merchant.enabled) throw new UnauthorizedException('所属商户已停用');

    const all = permissionsFor(user.accountType);
    const perms = new Set<string>();
    for (const r of user.roles) {
      if (r.accountType !== user.accountType) continue;
      (r.isAdmin ? all : r.permissions).forEach((p) => all.includes(p) && perms.add(p));
    }
    return {
      id: user.id,
      username: user.username,
      accountType: user.accountType,
      factoryId: user.factoryId,
      merchantId: user.merchantId,
      permissions: [...perms].sort(),
    };
  }

  async profile(authUser: AuthUser) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: authUser.id },
      include: { factory: true, merchant: true, roles: true },
    });
    return {
      id: user.id,
      username: user.username,
      nickname: user.nickname,
      accountType: user.accountType,
      orgName: user.factory?.name ?? user.merchant?.name ?? '平台',
      roles: user.roles.map((r) => r.name),
      permissions: authUser.permissions,
      menus: menusFor(user.accountType, new Set(authUser.permissions)),
    };
  }

  async changePassword(id: number, oldPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id } });
    if (!(await bcrypt.compare(oldPassword, user.passwordHash))) throw new UnauthorizedException('原密码错误');
    await this.prisma.user.update({ where: { id }, data: { passwordHash: await bcrypt.hash(newPassword, 10) } });
    return { ok: true };
  }
}
