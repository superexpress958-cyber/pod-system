import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { AccountType } from '@prisma/client';
import { IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser, RequirePerms, scopeWhere } from '../common/current-user.js';
import { permissionsFor } from '../common/menus.js';
import { PrismaService } from '../common/prisma.service.js';

class RoleDto {
  @IsString() name: string;
  @IsArray() @IsString({ each: true }) permissions: string[];
  @IsOptional() @IsBoolean() isAdmin?: boolean;
  /** 只有平台可指定，工厂/商户账号自动用自己的 */
  @IsOptional() @IsEnum(AccountType) accountType?: AccountType;
  @IsOptional() @IsInt() factoryId?: number;
  @IsOptional() @IsInt() merchantId?: number;
}

@Injectable()
export class RolesService {
  constructor(private prisma: PrismaService) {}

  /** 平台可管理所有角色；工厂/商户只能管理自己组织的角色 */
  private resolveOwner(user: AuthUser, dto: Partial<RoleDto>) {
    if (user.accountType !== 'PLATFORM') {
      return { accountType: user.accountType, ...scopeWhere(user) };
    }
    const accountType = dto.accountType ?? 'PLATFORM';
    if (accountType === 'FACTORY' && !dto.factoryId) throw new BadRequestException('请选择工厂');
    if (accountType === 'MERCHANT' && !dto.merchantId) throw new BadRequestException('请选择商户');
    return {
      accountType,
      factoryId: accountType === 'FACTORY' ? dto.factoryId : undefined,
      merchantId: accountType === 'MERCHANT' ? dto.merchantId : undefined,
    };
  }

  private checkPerms(type: AccountType, perms: string[]) {
    const allowed = new Set(permissionsFor(type));
    const bad = perms.filter((p) => !allowed.has(p));
    if (bad.length) throw new BadRequestException(`该账户类型不支持这些权限：${bad.join(', ')}`);
  }

  private async findOwned(user: AuthUser, id: number) {
    const role = await this.prisma.role.findFirst({ where: { id, ...scopeWhere(user) } });
    if (!role) throw new ForbiddenException('角色不存在或无权操作');
    if (user.accountType !== 'PLATFORM' && role.accountType !== user.accountType) throw new ForbiddenException('无权操作');
    return role;
  }

  list(user: AuthUser, q: { accountType?: AccountType; factoryId?: number; merchantId?: number }) {
    const where =
      user.accountType === 'PLATFORM'
        ? { accountType: q.accountType, factoryId: q.factoryId, merchantId: q.merchantId }
        : { accountType: user.accountType, ...scopeWhere(user) };
    return this.prisma.role.findMany({
      where,
      orderBy: { id: 'asc' },
      include: { factory: { select: { name: true } }, merchant: { select: { name: true } }, _count: { select: { users: true } } },
    });
  }

  create(user: AuthUser, dto: RoleDto) {
    const owner = this.resolveOwner(user, dto);
    this.checkPerms(owner.accountType, dto.permissions);
    return this.prisma.role.create({ data: { name: dto.name, permissions: dto.permissions, isAdmin: !!dto.isAdmin, ...owner } });
  }

  async update(user: AuthUser, id: number, dto: RoleDto) {
    const role = await this.findOwned(user, id);
    this.checkPerms(role.accountType, dto.permissions);
    return this.prisma.role.update({ where: { id }, data: { name: dto.name, permissions: dto.permissions, isAdmin: dto.isAdmin ?? role.isAdmin } });
  }

  async remove(user: AuthUser, id: number) {
    await this.findOwned(user, id);
    const used = await this.prisma.user.count({ where: { roles: { some: { id } } } });
    if (used) throw new BadRequestException(`还有 ${used} 个用户在用这个角色，先把他们换到别的角色`);
    await this.prisma.role.delete({ where: { id } });
    return { ok: true };
  }
}

@Controller('roles')
export class RolesController {
  constructor(private svc: RolesService) {}

  @Get() @RequirePerms('roles:view', 'users:manage') // 编辑用户时要选角色
  list(@CurrentUser() u: AuthUser, @Query() q: any) {
    return this.svc.list(u, {
      accountType: q.accountType || undefined,
      factoryId: q.factoryId ? +q.factoryId : undefined,
      merchantId: q.merchantId ? +q.merchantId : undefined,
    });
  }
  @Post() @RequirePerms('roles:manage')
  create(@CurrentUser() u: AuthUser, @Body() dto: RoleDto) {
    return this.svc.create(u, dto);
  }
  @Put(':id') @RequirePerms('roles:manage')
  update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: RoleDto) {
    return this.svc.update(u, id, dto);
  }
  @Delete(':id') @RequirePerms('roles:manage')
  remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(u, id);
  }
}

@Module({ controllers: [RolesController], providers: [RolesService] })
export class RolesModule {}
