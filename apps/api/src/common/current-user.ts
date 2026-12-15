import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { AccountType } from '@prisma/client';

/** 当前登录用户（用 class 以便装饰器元数据可用） */
export class AuthUser {
  declare id: number;
  declare username: string;
  declare accountType: AccountType;
  declare factoryId: number | null;
  declare merchantId: number | null;
  declare permissions: string[];
}

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);

export const PERMS_KEY = 'perms';
/** 接口需要的权限码（满足任一即可） */
export const RequirePerms = (...perms: string[]) => SetMetadata(PERMS_KEY, perms);

export const PUBLIC_KEY = 'public';
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/**
 * 数据隔离：工厂账号只能看自己工厂的数据，商户账号只能看自己商户的数据，平台不受限。
 * 用在任何带 factoryId / merchantId 的查询上。
 */
export function scopeWhere(user: AuthUser): { factoryId?: number; merchantId?: number } {
  if (user.accountType === 'FACTORY') return { factoryId: user.factoryId! };
  if (user.accountType === 'MERCHANT') return { merchantId: user.merchantId! };
  return {};
}
