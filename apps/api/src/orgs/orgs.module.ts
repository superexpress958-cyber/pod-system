import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Module, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { IsBoolean, IsOptional, IsString, MinLength } from 'class-validator';
import { AuthUser, CurrentUser, RequirePerms } from '../common/current-user.js';
import { FACTORY_ROLES } from '../piecework/claim-helpers.js';
import { PrismaService } from '../common/prisma.service.js';

class OrgDto {
  @IsString() name: string;
  @IsOptional() @IsString() country?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() remark?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
  /** 新建时可同时建一个管理员账号 */
  @IsOptional() @IsString() adminUsername?: string;
  @IsOptional() @IsString() @MinLength(6) adminPassword?: string;
}

function platformOnly(u: AuthUser) {
  if (u.accountType !== 'PLATFORM') throw new ForbiddenException('只有平台可以操作');
}

@Injectable()
export class OrgsService {
  constructor(private prisma: PrismaService) {}

  /** 新组织自带一个“管理员”角色（拥有该账户类型全部权限），可选建管理员账号 */
  private async bootstrapAdmin(kind: 'FACTORY' | 'MERCHANT', orgId: number, dto: OrgDto) {
    const owner = kind === 'FACTORY' ? { factoryId: orgId } : { merchantId: orgId };
    const role = await this.prisma.role.create({ data: { name: '管理员', accountType: kind, isAdmin: true, permissions: [], ...owner } });
    if (dto.adminUsername && dto.adminPassword) {
      if (await this.prisma.user.findUnique({ where: { username: dto.adminUsername } })) throw new BadRequestException('管理员账号已存在');
      await this.prisma.user.create({
        data: {
          username: dto.adminUsername, nickname: `${dto.name}管理员`, accountType: kind, ...owner,
          passwordHash: await bcrypt.hash(dto.adminPassword, 10), roles: { connect: { id: role.id } },
        },
      });
    }
  }

  factories() {
    return this.prisma.factory.findMany({ orderBy: { id: 'asc' }, include: { _count: { select: { users: true } } } });
  }
  async createFactory(dto: OrgDto) {
    const f = await this.prisma.factory.create({ data: { name: dto.name, country: dto.country, remark: dto.remark, enabled: dto.enabled ?? true } });
    await this.bootstrapAdmin('FACTORY', f.id, dto);
    await this.prisma.role.createMany({ data: FACTORY_ROLES.map((r) => ({ ...r, factoryId: f.id })) });
    return f;
  }
  updateFactory(id: number, dto: OrgDto) {
    return this.prisma.factory.update({ where: { id }, data: { name: dto.name, country: dto.country, remark: dto.remark, enabled: dto.enabled } });
  }

  merchants() {
    return this.prisma.merchant.findMany({ orderBy: { id: 'asc' }, include: { _count: { select: { users: true } } } });
  }
  async createMerchant(dto: OrgDto) {
    const m = await this.prisma.merchant.create({ data: { name: dto.name, phone: dto.phone, enabled: dto.enabled ?? true } });
    await this.bootstrapAdmin('MERCHANT', m.id, dto);
    return m;
  }
  updateMerchant(id: number, dto: OrgDto) {
    return this.prisma.merchant.update({ where: { id }, data: { name: dto.name, phone: dto.phone, enabled: dto.enabled } });
  }

  async options() {
    const [factories, merchants] = await Promise.all([
      this.prisma.factory.findMany({ select: { id: true, name: true }, orderBy: { id: 'asc' } }),
      this.prisma.merchant.findMany({ select: { id: true, name: true }, orderBy: { id: 'asc' } }),
    ]);
    return { factories, merchants };
  }
}

@Controller()
export class OrgsController {
  constructor(private svc: OrgsService) {}

  @Get('orgs/options')
  options(@CurrentUser() u: AuthUser) {
    platformOnly(u);
    return this.svc.options();
  }

  @Get('factories') @RequirePerms('factories:view')
  factories(@CurrentUser() u: AuthUser) { platformOnly(u); return this.svc.factories(); }
  @Post('factories') @RequirePerms('factories:manage')
  createFactory(@CurrentUser() u: AuthUser, @Body() dto: OrgDto) { platformOnly(u); return this.svc.createFactory(dto); }
  @Put('factories/:id') @RequirePerms('factories:manage')
  updateFactory(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: OrgDto) { platformOnly(u); return this.svc.updateFactory(id, dto); }

  @Get('merchants') @RequirePerms('merchants:view')
  merchants(@CurrentUser() u: AuthUser) { platformOnly(u); return this.svc.merchants(); }
  @Post('merchants') @RequirePerms('merchants:manage')
  createMerchant(@CurrentUser() u: AuthUser, @Body() dto: OrgDto) { platformOnly(u); return this.svc.createMerchant(dto); }
  @Put('merchants/:id') @RequirePerms('merchants:manage')
  updateMerchant(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: OrgDto) { platformOnly(u); return this.svc.updateMerchant(id, dto); }
}

@Module({ controllers: [OrgsController], providers: [OrgsService] })
export class OrgsModule {}
