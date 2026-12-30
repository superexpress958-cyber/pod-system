import { Module } from '@nestjs/common';
import { ArtModule } from './art/art.module.js';
import { FilesModule } from './files/files.module.js';
import { MyProductsModule } from './my-products/my-products.module.js';
import { ProductsModule } from './products/products.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { FinanceModule } from './finance/finance.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { LedgerModule } from './ledger/ledger.module.js';
import { PieceworkModule } from './piecework/piecework.module.js';
import { ProductionModule } from './production/production.module.js';
import { ShopsModule } from './shops/shops.module.js';
import { AuthModule } from './auth/auth.module.js';
import { PrismaModule } from './common/prisma.service.js';
import { OrgsModule } from './orgs/orgs.module.js';
import { RolesModule } from './roles/roles.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [PrismaModule, AuthModule, UsersModule, RolesModule, OrgsModule, FilesModule, ProductsModule, ArtModule, MyProductsModule, ShopsModule, OrdersModule, ProductionModule, PieceworkModule, LedgerModule, FinanceModule, DashboardModule],
})
export class AppModule {}
