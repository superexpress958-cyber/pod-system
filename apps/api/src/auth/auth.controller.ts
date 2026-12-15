import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { AccountType } from '@prisma/client';
import { IsString, MinLength } from 'class-validator';
import { AuthUser, CurrentUser, Public } from '../common/current-user.js';
import { permissionsFor, permTreeFor } from '../common/menus.js';
import { AuthService } from './auth.service.js';

class LoginDto {
  @IsString() username: string;
  @IsString() password: string;
}
class ChangePasswordDto {
  @IsString() oldPassword: string;
  @IsString() @MinLength(6) newPassword: string;
}

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Public()
  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.username, dto.password);
  }

  /** 当前用户信息 + 按账户类型和权限过滤后的菜单 */
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.profile(user);
  }

  /** 当前账户类型下可分配的权限和完整菜单（角色编辑用） */
  @Get('permission-tree')
  permissionTree(@CurrentUser() user: AuthUser, @Query('accountType') accountType?: AccountType) {
    // 平台可以查看任意账户类型的权限树（给工厂/商户建角色时用）
    const type = user.accountType === 'PLATFORM' && accountType && accountType in AccountType ? accountType : user.accountType;
    return { permissions: permissionsFor(type), tree: permTreeFor(type) };
  }

  @Post('change-password')
  changePassword(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(user.id, dto.oldPassword, dto.newPassword);
  }
}
