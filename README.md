# POD 生产系统

一个网站，三种账户：**平台**、**工厂**、**商户**。登录后按账户类型显示不同菜单，账户下再按角色细分到每个页面的「查看 / 管理」权限，数据按组织隔离（工厂只看自己工厂，商户只看自己商户）。

功能参考：`docs/` 下三份功能清单（工厂端、平台后台、商家端）。

## 技术栈
- 前端 `apps/web`：Vue 3 + TypeScript + Element Plus + Pinia + Vue Router（Vite）
- 后端 `apps/api`：NestJS + Prisma + PostgreSQL，JWT 登录

## 本地运行
```bash
pnpm install                          # 需要 pnpm 12（会自动生成 Prisma Client）
docker compose up -d                 # 启动 PostgreSQL（或用本机的 Postgres）
cp apps/api/.env.example apps/api/.env
pnpm --filter api prisma migrate dev # 建表
pnpm --filter api seed               # 演示账号
pnpm dev:api                         # http://localhost:3000/api
pnpm dev:web                         # http://localhost:5173
```

演示账号：`admin / admin123`（平台）、`factory / factory123`（工厂）、`merchant / merchant123`（商户）。上线前务必改密码和 `JWT_SECRET`。

## 上传文件
图片保存在 `apps/api/uploads/`（可用环境变量 `UPLOAD_DIR` 改位置），通过 `/api/files/...` 访问。备份时记得连这个目录一起备份。

## 设计器怎么出生产稿
- 画布固定 600×600，产品底图等比放入；颜色预览 = 背景色 + 底图“正片叠底”。
- 设计图层裁剪在可印区域内。保存时每个印刷面生成：效果图（带产品）和生产稿（只含可印区域、透明背景、按「印刷尺寸 cm ÷ 2.54 × DPI」放大）。

## 权限是怎么工作的
- 全站菜单只在一个地方定义：`apps/api/src/common/menus.ts`。每个菜单项标明哪些账户类型能看到。
- 每个页面自动有两个权限码：`<key>:view` 和 `<key>:manage`，在「角色管理」里勾选。
- 角色打开「全部权限」后，拥有该账户类型的所有权限，以后新增的页面也自动有。
- 后端接口用 `@RequirePerms('users:manage')` 校验权限，用 `scopeWhere(user)` 做数据隔离。
- 前端路由只允许进入后端返回的菜单里有的页面。

## 分期
1. ✅ 基础：登录、账户类型、角色权限、数据隔离、用户/角色/工厂/商户管理
2. ✅ 产品与设计：产品模板（颜色/尺码/变体价格/印刷面）、选品、产品详情、素材库、设计器（Fabric.js）、我的产品（效果图 + 生产稿）
3. 订单与生产：订单、排程、生产计划、标签打印、扫码发货
4. 仓储与报表
5. 平台对接：Amazon / Shein / Temu、物流面单、支付充值

其余菜单页面目前显示「建设中」。
