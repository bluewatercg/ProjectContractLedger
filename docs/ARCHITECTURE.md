# 系统架构设计

本文按 2026-12-15 的源码描述实际模块和数据流。产品范围见[PRD](user-guide/PRD.md)，字段细节见[数据库设计](development/Database_Design.md)，页面规则见[界面设计规范](design/specs/Design_Spec.md)。历史方案不能作为生产已部署能力的证明。

## 架构概览

```mermaid
flowchart TB
    UI[Vue 3 页面与组件] --> Store[Pinia 与 API 客户端]
    Store --> Gateway[Vite 开发代理或生产 Nginx]
    Gateway --> Middleware[Koa 中间件与 JWT 认证]
    Middleware --> Kit[套账上下文校验]
    Kit --> Controller[业务控制器]
    Controller --> Service[业务服务]
    Service --> ORM[TypeORM 与 MySqlAppDataSource]
    ORM --> DB[(MySQL)]
    Service --> Cache[进程内统计和报表缓存]
    Service --> Files[本地附件目录]
    Cron[node-cron 定时任务] --> WeCom[WecomService]
    Controller --> WeCom
    WeCom --> Service
    WeCom --> Webhook[企业微信 Webhook]
```

前端静态文件与后端 API 分开构建。Redis 目前只有配置项，不是统计、报表或会话的已接入共享存储；附件写入本地文件系统，没有 MinIO 适配层。

## 模块与代码入口

| 模块 | 源码入口 | 职责 |
| --- | --- | --- |
| 页面与路由 | `apps/frontend/src/views/`、`apps/frontend/src/router/index.ts` | 业务页面、详情跳转、登录路由守卫 |
| 状态与请求 | `apps/frontend/src/stores/`、`apps/frontend/src/api/` | 登录、套账和 API 请求 |
| 服务装配 | `apps/backend/src/configuration.ts` | 框架组件、中间件、异常过滤与 JWT 配置检查 |
| 业务 API | `apps/backend/src/controller/` | 参数、上下文、业务服务调用和响应 |
| 业务规则 | `apps/backend/src/service/` | 合同、开票计划、发票、收款、对账、提醒、订阅 |
| 实体模型 | `apps/backend/src/entity/` | TypeORM 表结构与关系 |
| 日期和金额口径 | `apps/backend/src/utils/contract-lifecycle.ts`、`apps/backend/src/utils/invoice-summary.ts` | 业务日、履约派生状态、有效发票及收款汇总 |
| 数据库迁移 | `database/migrations/`、`apps/backend/scripts/run-sql-migration.js` | 独立 SQL 变更及执行入口 |

控制器返回的 `success`、`message`、`code` 与 HTTP 状态需分别理解。前端不能只检查 HTTP 200 判断写入成功。

## 请求、认证与套账

`configuration.ts` 注册顺序为 CORS、Report、Auth、Kit。AuthMiddleware 使用 HS256 验证 Bearer JWT，并将用户信息放入 `ctx.state.user`；登录、刷新、部分配置和健康检查等路径有白名单。

KitMiddleware 读取 `X-Kit-Id`，检查安全正整数和用户的套账权限后写入 `ctx.state.kitId`。没有显式头时尝试取得该用户的默认套账。具体业务的查询、关联和写入仍需使用并校验该上下文。

部分控制器支持 `viewAll=true` 并取消服务查询的 kitId 过滤。这不等于中间件已经替这些查询完成逐套账授权；跨套账访问必须按具体接口审查，不能仅凭前端菜单或角色显示作出安全保证。

`MainConfiguration.onReady()` 要求 JWT_SECRET 至少 32 字符。`InitService` 只在不存在 admin 时尝试创建管理员，要求 INITIAL_ADMIN_PASSWORD 至少 12 位，不提供默认密码，也不重置现有用户。

HTTPS 终止、TLS 版本、字段加密、集中审计与外部监控不是这套应用代码可以直接证明的部署属性。

## 数据模型与业务分层

```mermaid
erDiagram
    Kit ||--o{ Customer : scopes
    Kit ||--o{ Contract : scopes
    Kit ||--o{ Invoice : scopes
    Kit ||--o{ Payment : scopes
    Customer ||--o{ Contract : owns
    Contract ||--o{ ContractInvoicePlan : schedules
    Contract ||--o{ Invoice : generates
    Invoice ||--o{ InvoicePlanAllocation : allocates
    ContractInvoicePlan ||--o{ InvoicePlanAllocation : receives
    Invoice ||--o{ Payment : receives
    Invoice ||--o{ Reconciliation : reconciles
    Contract ||--o{ ContractAttachment : contains
    Invoice ||--o{ InvoiceAttachment : contains
    Kit ||--o{ SubscriptionRecord : scopes
    SubscriptionRecord ||--o{ SubscriptionRenewalRecord : renews
```

图中使用实体类名，不表示表名或列名。实际主键与业务字段是 `id`、`contract_number`、`invoice_number`、`total_amount`、`start_date`、`end_date` 等，以实体为准。没有独立的合同里程碑或支付附件实体时，不把它们画成既有能力。

### 合同生命周期

合同持久化状态为 `draft`、`active`、`completed`、`cancelled`、`expired_non_renewed`。`contract-lifecycle.ts` 另外计算展示状态：

- 原始状态 active 且开始日在未来，展示为 pending。
- 原始状态 active 且结束日早于今天，展示为 expired。
- 原始状态 completed 且结束日晚于今天，展示为 conflict。
- 其余保留原始状态，日期边界按东八区业务日处理。

续签确认、明确不续签及 `previous_contract_id` 形成的前后合同关系独立于财务结清。合同还保存 `contract_type`、`business_category_id`、`project_owner` 等业务字段；增加字段的实体声明不代表存量数据库已应用对应迁移。

### 开票、收款与对账

发票关联一个合同；一张发票可分摊到开票计划，也可登记多笔收款。Reconciliation 直接关联发票，保存票面、已收、差额、匹配状态与审批状态；它不是 Payment 的替代状态机。

| 对象 | 状态或口径 |
| --- | --- |
| Invoice | `draft`、`sent`、`paid`、`overdue`、`cancelled`、`bad_debt` |
| Payment | `pending`、`completed`、`failed` |
| Reconciliation.status | `matched`、`partial`、`overpaid`、`underpaid`、`unmatched` |
| Reconciliation.approval_status | `pending`、`approved`、`rejected` |

共享汇总中的有效发票排除 draft 和 cancelled；收款只累计 completed 且与发票同套账的记录。每张发票先换算成分，再计算 `max(0, total_amount - completed receipts - bad_debt_amount)`，最后求和；超收另列，不让一张票的超收抵消另一张票的欠款。具体报表范围与筛选仍需看对应调用方，不能只按发票状态名称推断金额。

作废使用专用入口记录 `void_reason`、`voided_by`、`voided_at` 并保留历史。涉及作废、收款、坏账、对账、附件和分摊的受保护写入通过事务锁定发票并校验终态，关联计划需重算；普通状态编辑不能代替作废流程。详细约束见[业务状态关系](user-guide/业务状态关系说明.md)。

## 提醒与企业微信

ReminderService 汇总合同续签、履约、待开票、待收款事项。WecomService 组合财务总览、账龄、续签、待办和订阅板块，通过 Webhook 发送。

续签财务摘要分别统计合同总额、completed 收款笔数、待收发票张数及金额、未开票计划期数及余额，并计算其他待开票差额。收款笔数、发票张数、计划期数是不同单位，不可互相减算。

默认 node-cron 表达式是 `0 9 * * 1-5`，跟随后端进程时区；部署设置 TZ 为 Asia/Shanghai。定时任务使用配置的 WECOM_KIT_ID，手动推送按认证后的套账上下文调用。发送成功后才记录订阅推送日志。

`isPushing` 防重只在当前进程生效。多实例各自启动定时器会有重复推送风险，现有实现没有分布式锁或全局任务选主。

## 订阅续费台账

SubscriptionRecord 保存服务资料，SubscriptionRenewalRecord 保存每次续费期间、费用、提醒日期和 active/completed/voided 状态。详情页主流程使用 renewal-records 接口，新增生效续费记录会完成旧生效记录，并支持续费合同和发票附件。

实现边界：

- 费用为手工登记，没有支付网关和自动扣款。
- 主表到期日可空，但没有专用“永久订阅”状态。
- once/daily 提醒基于生效续费记录 next_reminder_date；remind_days_before 未参与当前推送日期查询。
- 新增续费记录不自动更新主表 current_expiry_date 和 next_reminder_start_date，机器人里关于自动滚动的旧文案与写入行为不一致。
- 空费用统计的已知限制见 PRD，不把空值默认转换为 0 视为可靠的实际支付记录。

## 缓存、文件与多实例限制

StatisticsService 和 ReportService 各自维护 Map，默认 TTL 为 300 秒，写入通过相关失效入口清除缓存。缓存不跨进程共享，某个进程清除不代表其他实例也已清除。

上传配置默认限制 10 MB，允许 PDF、JPG、JPEG、PNG，附件落到 UPLOAD_DIR，默认 `/app/uploads`。下载和预览走后端接口，PDF 页处理受保护资源的访问与返回；文件元数据在数据库，文件内容在磁盘或挂载卷。数据库备份不能替代附件备份。

当前代码不能直接宣称支持无状态水平扩容：进程内缓存、进程内推送锁、各实例定时任务与本地附件都需要额外的跨实例一致性安排。仓库也未提供读写分离、分片或通用插件框架。

## 开发与部署

| 场景 | 实际配置 |
| --- | --- |
| 本地前端 | Vite 默认端口 8000，代理 `/api` 到后端，可配置 VITE_API_TARGET |
| 本地后端 | 默认 8080；local 配置含固定数据库连接字段，会覆盖默认环境变量取值 |
| 生产后端 | bootstrap.js 加载工作目录 .env，config.prod.ts 读取 DB_*、JWT_SECRET 等 |
| 构建容器 | 后端 node:18-alpine，前端构建 node:22-alpine，前端运行 nginx:alpine |
| 分离式 Compose | 外部 MySQL，前后端独立镜像，命名卷 backend_uploads 与 backend_logs |
| GitHub Actions | 前后端各自构建发布，目标 linux/amd64；发布镜像不是自动切换生产 |

数据库 synchronize 与 migrationsRun 默认均关闭。`run-sql-migration.js` 接收一份 SQL 文件并按语句执行，不是自动发现全部迁移的版本管理器，也不承诺整份 DDL 可回滚。升级需检查目标库、适用顺序、备份和前后端镜像配对。

部署、健康检查和实际命令见[README](../README.md)。应用的 `/health` 返回数据库等状态信息，HTTP 200 本身不能代替数据库就绪判断。

## 文档与验证边界

后端使用 mwtsc、mwts 和 Jest；前端分别使用 Vite 构建与 vue-tsc 类型检查，前端 lint 命令带自动修复。页面交互以[界面设计规范](design/specs/Design_Spec.md)列出的页面和检查范围为准。

源码、构建、浏览器检查、通知实际送达和生产部署是不同证据。本文不将单项通过扩写成全系统验收，不将历史 PRD 中的规划条目改称已实现。