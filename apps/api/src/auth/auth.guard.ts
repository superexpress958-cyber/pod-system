import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PERMS_KEY, PUBLIC_KEY } from '../common/current-user.js';
import { AuthService } from './auth.service.js';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private jwt: JwtService,
    private reflector: Reflector,
    private auth: AuthService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;

    const req = ctx.switchToHttp().getRequest();
    const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    if (!token) throw new UnauthorizedException('请先登录');
    let payload: { sub: number };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException('登录已过期，请重新登录');
    }
    // 每次请求都从数据库读最新权限，停用账号或改角色立即生效
    req.user = await this.auth.loadAuthUser(payload.sub);

    const need = this.reflector.getAllAndOverride<string[]>(PERMS_KEY, targets);
    if (need?.length && !need.some((p) => req.user.permissions.includes(p))) {
      throw new ForbiddenException('没有权限');
    }
    return true;
  }
}
