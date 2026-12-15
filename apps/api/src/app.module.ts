import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { PrismaModule } from './common/prisma.service.js';
import { OrgsModule } from './orgs/orgs.module.js';
import { RolesModule } from './roles/roles.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [PrismaModule, AuthModule, UsersModule, RolesModule, OrgsModule],
})
export class AppModule {}
