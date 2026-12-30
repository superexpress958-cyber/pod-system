import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { AccountType, Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, MinLength } from 'class-validator';
import { AuthUser, CurrentUser, RequirePerms, scopeWhere } from '../common/current-user.js';
import { PrismaService } from '../common/prisma.service.js';

class UserDto {
  @IsString() username: string;
  @IsOptional() @IsString() @MinLength(6) password?: string;
  @IsOptional() @IsString() nickname?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsArray() @IsInt({ each: true }) roleIds: number[];
  @IsOptional() @IsEnum(AccountType) accountType?: AccountType;
  @IsOptional() @IsInt() factoryId?: number;
  @IsOptional() @IsInt() merchantId?: number;
}

const SAFE_SELECT = {
  id: true, username: true, nickname: true, phone: true, enabled: true, accountType: true,
  factoryId: true, merchantId: true, lastLoginAt: true, createdAt: true,
  factory: { select: { name: true } }, merchant: { select: { name: true } },
  roles: { select: { id: true, name: true } },
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  private resolveOwner(user: AuthUser, dto: Partial<UserDto>) {
    if (user.accountType !== 'PLATFORM') return { accountType: user.accountType, factoryId: user.factoryId, merchantId: user.merchantId };
    const accountType = dto.accountType ?? 'PLATFORM';
    if (accountType === 'FACTORY' && !dto.factoryId) throw new BadRequestException('请选择工厂');
    if (accountType === 'MERCHANT' && !dto.merchantId) throw new BadRequestException('请选择商户');
    return {
      accountType,
      factoryId: accountType === 'FACTORY' ? dto.factoryId! : null,
      merchantId: accountType === 'MERCHANT' ? dto.merchantId! : null,
    };
  }

  /** 角色必须和用户属于同一账户类型、同一组织 */
  private async checkRoles(owner: { accountType: AccountType; factoryId: number | null; merchantId: number | null }, roleIds: number[]) {
    if (!roleIds.length) return;
    const ok = await this.prisma.role.count({
      where: { id: { in: roleIds }, accountType: owner.accountType, factoryId: owner.factoryId, merchantId: owner.merchantId },
    });
    if (ok !== new Set(roleIds).size) throw new BadRequestException('所选角色和用户不属于同一个组织');
  }

  private async findOwned(user: AuthUser, id: number) {
    const target = await this.prisma.user.findFirst({ where: { id, ...scopeWhere(user) } });
    if (!target || (user.accountType !== 'PLATFORM' && target.accountType !== user.accountType)) {
      throw new ForbiddenException('用户不存在或无权操作');
    }
    return target;
  }

  async list(user: AuthUser, q: { keyword?: string; accountType?: AccountType; page: number; pageSize: number }) {
    const where: Prisma.UserWhereInput = {
      ...(user.accountType === 'PLATFORM' ? { accountType: q.accountType } : { accountType: user.accountType, ...scopeWhere(user) }),
      ...(q.keyword ? { OR: [{ username: { contains: q.keyword } }, { nickname: { contains: q.keyword } }] } : {}),
    };
    const [total, items] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({ where, select: SAFE_SELECT, orderBy: { id: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return { total, items };
  }

  async create(user: AuthUser, dto: UserDto) {
    if (!dto.password) throw new BadRequestException('请设置密码');
    const owner = this.resolveOwner(user, dto);
    await this.checkRoles(owner, dto.roleIds);
    if (await this.prisma.user.findUnique({ where: { username: dto.username } })) throw new BadRequestException('账号已存在');
    return this.prisma.user.create({
      data: {
        username: dto.username, nickname: dto.nickname, phone: dto.phone, enabled: dto.enabled ?? true,
        passwordHash: await bcrypt.hash(dto.password, 10), ...owner,
        roles: { connect: dto.roleIds.map((id) => ({ id })) },
      },
      select: SAFE_SELECT,
    });
  }

  async update(user: AuthUser, id: number, dto: UserDto) {
    const target = await this.findOwned(user, id);
    await this.checkRoles(target, dto.roleIds);
    if (id === user.id && dto.enabled === false) throw new BadRequestException('不能停用自己');
    return this.prisma.user.update({
      where: { id },
      data: {
        nickname: dto.nickname, phone: dto.phone, enabled: dto.enabled,
        ...(dto.password ? { passwordHash: await bcrypt.hash(dto.password, 10) } : {}),
        roles: { set: dto.roleIds.map((rid) => ({ id: rid })) },
      },
      select: SAFE_SELECT,
    });
  }

  async remove(user: AuthUser, id: number) {
    if (id === user.id) throw new BadRequestException('不能删除自己');
    await this.findOwned(user, id);
    if (await this.prisma.workClaim.count({ where: { userId: id } })) throw new BadRequestException('这个员工有计件记录，不能删除，请改为停用');
    if (await this.prisma.stockEntry.count({ where: { OR: [{ createdById: id }, { voidedById: id }] } })) throw new BadRequestException('这个员工录过库存流水，不能删除，请改为停用');
    await this.prisma.user.delete({ where: { id } });
    return { ok: true };
  }
}

@Controller('users')
export class UsersController {
  constructor(private svc: UsersService) {}

  @Get() @RequirePerms('users:view')
  list(@CurrentUser() u: AuthUser, @Query() q: any) {
    return this.svc.list(u, {
      keyword: q.keyword || undefined,
      accountType: q.accountType || undefined,
      page: Math.max(1, +q.page || 1),
      pageSize: Math.min(100, +q.pageSize || 20),
    });
  }
  @Post() @RequirePerms('users:manage')
  create(@CurrentUser() u: AuthUser, @Body() dto: UserDto) {
    return this.svc.create(u, dto);
  }
  @Put(':id') @RequirePerms('users:manage')
  update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: UserDto) {
    return this.svc.update(u, id, dto);
  }
  @Delete(':id') @RequirePerms('users:manage')
  remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(u, id);
  }
}

@Module({ controllers: [UsersController], providers: [UsersService] })
export class UsersModule {}
