# ProjectContractLedger

面向客户合同、开票、分笔收款、对账及外部服务续费的管理台账。后端使用 Midway.js、Koa 和 TypeORM，前端使用 Vue 3、Element Plus 和 Pinia。

[中文](#中文版本) | [English](#english-version)

## 中文版本

本文按 2026-12-15 的当前源码说明实现范围，不以历史版本号推断功能。生产环境实际使用的提交、镜像和数据库结构需要单独核对。

## 核心功能

| 模块 | 当前实现 |
| --- | --- |
| 客户与套账 | 客户名称、联系资料、税号及银行信息，套账切换与用户授权 |
| 合同 | 合同类型、业务分类、项目负责人、履约日期、续签与不续签处理、前后合同关联、附件 |
| 开票计划与发票 | 分期开票计划、发票分摊、部分开票、作废、坏账登记、附件 |
| 收款 | 同一发票登记多笔收款，记录状态、支付方式和代付客户 |
| 对账 | 按发票比对票面与收款金额，登记差异、原因和审批状态 |
| 仪表板与报表 | 合同、发票、收款和对账统计，账龄、时间维度筛选、图表与导出 |
| 提醒 | 合同续签、履约、待开票、待收款，以及企业微信定时或手动推送 |
| 订阅台账 | 服务类型、责任人、续费记录、费用手工登记、合同与发票附件、once/daily 提醒 |
| 页面交互 | 列表筛选与清空、固定操作列、表单提交防重、失败保留输入、PDF 预览及返回入口 |

订阅台账用于记录外部服务续费，不是支付网关，不会自动扣款。页面交互的详细范围见[界面设计规范](docs/design/specs/Design_Spec.md)。

## 业务流程与金额口径

```mermaid
flowchart LR
    Customer[客户] --> Contract[合同与履约日期]
    Contract --> Plan[分期开票计划]
    Contract --> Invoice[发票]
    Plan --> Allocation[开票分摊]
    Allocation --> Invoice
    Invoice --> Payment[一笔或多笔收款]
    Invoice --> Reconciliation[对账与差异审批]
    Contract --> Renewal[续签或不续签决策]
```

- 合同履约状态、发票状态、收款状态和对账状态分别管理。收款完成不等于履约完成，合同到期也不等于财务结清。
- 合同原始状态与按日期计算的展示状态分开。当前日期按东八区业务日处理；有效合同可展示为未开始、执行中或已到期，提前标记完成但结束日仍在未来的合同会显示状态冲突。
- 当前共享发票汇总排除 `draft`、`cancelled` 发票，只累计同套账且 `status=completed` 的收款。每张发票的待收金额为 `max(0, 含税总额 - 已完成收款 - 坏账金额)`，超收单独统计，不能抵消其他发票欠款。
- 发票作废是保留历史的终态，不是物理删除；通过专用操作记录原因、操作人和时间，并重算关联开票计划。
- 续签推送分别显示合同总额、已收笔数、待收发票张数与金额、待开票期数与金额。已收笔数统计收款记录，待收张数统计发票，两者不能相减作为剩余期数。

业务规则见[业务状态关系](docs/user-guide/业务状态关系说明.md)，实体与字段见[数据库设计](docs/development/Database_Design.md)。

## 技术栈与项目结构

| 层 | 实现 |
| --- | --- |
| 前端 | Vue 3、TypeScript、Vite、Element Plus、Pinia、Vue Router、Axios、ECharts |
| 后端 | Midway.js 3、Koa、TypeScript、TypeORM、JWT、Swagger |
| 持久化 | MySQL、服务器本地附件目录 |
| 缓存 | StatisticsService 与 ReportService 的进程内 Map 缓存，默认 TTL 为 300 秒 |
| 部署 | 前后端独立 Dockerfile，前端 Nginx，后端 Node.js，GitHub Actions 构建并发布镜像 |

仓库保留 Redis 配置，但当前统计和报表缓存不是 Redis；当前附件上传也没有接入 MinIO。不要将配置项或历史规划当成已经运行的集成。

```text
apps/backend/src/    后端控制器、服务、实体、中间件、配置与工具
apps/backend/test/   后端测试
apps/frontend/src/   页面、组件、API、状态管理、路由与样式
database/            初始化 SQL 与独立迁移
deployment/          分离式部署配置和环境模板
docs/                产品、架构、数据库、交互和业务文档
testing/             集成、页面和性能检查脚本
```

## 本地开发

### 准备环境

- 使用 Yarn 1.x 安装依赖，并准备独立的开发 MySQL 数据库。
- 仓库后端 Dockerfile 使用 `node:18-alpine`，前端构建使用 `node:22-alpine`。这是现有构建配置，不是对运行时安全支持周期的承诺；后端 package.json 中较低的 engines 下限不代表已验证所有旧版本。
- 数据库自动同步和自动迁移在默认配置中均关闭。首次使用需要核对初始化脚本和适用迁移；已有库先备份，不要重放初始化 SQL 或种子数据。

```bash
git clone --branch midwayjs https://github.com/bluewatercg/projectcontractledger.git
cd projectcontractledger
yarn install-all
```

### 配置后端

本地模式使用 [config.local.ts](apps/backend/src/config/config.local.ts)，其中数据库主机、端口、用户名和库名会覆盖默认配置。先改为自己的开发库；仅设置 `DB_HOST` 等变量并不会覆盖这些固定值。不要直接连接文件中预置的远端地址。

在启动后端的终端设置以下环境变量：

| 变量 | 要求 |
| --- | --- |
| `DB_PASSWORD` | 自己的开发库密码 |
| `JWT_SECRET` | 至少 32 个字符的独立随机密钥，可用 `openssl rand -base64 48` 生成 |
| `INITIAL_ADMIN_PASSWORD` | 首次创建 admin 时至少 12 位；已有 admin 不会因此重置密码 |
| `UPLOAD_DIR` | 当前用户可写的附件目录，避免本地误用默认 `/app/uploads` |
| `WECOM_ENABLED` | 开发环境保持 `false`，避免发送真实提醒 |

生产启动入口 `bootstrap.js` 会读取工作目录的 `.env`。开发命令不经过该入口，不能假定 `.env.local` 会自动生效；上述变量应明确传入后端进程。

### 启动前后端

分别打开两个终端。

```bash
# 终端一，已配置后端环境变量
cd apps/backend
yarn dev
```

```bash
# 终端二，从仓库根目录执行
cd apps/frontend
yarn dev
```

前端默认访问 `http://localhost:8000`，后端为 `http://localhost:8080`，Swagger 为后端的 `/api-docs`。前端 `/api` 开发代理默认连接 `localhost:8080`，可通过 `VITE_API_TARGET` 调整。

首次管理员用户名是 `admin`，没有默认密码。数据库必须先具备应用所需结构，设置初始密码不会自动建表。

### 构建与检查命令

| 工作目录 | 命令 | 用途 |
| --- | --- | --- |
| 仓库根目录 | `yarn build-all` | 依次构建后端和前端 |
| `apps/backend` | `yarn build` | 编译后端 |
| `apps/backend` | `yarn lint` | 检查后端规范 |
| `apps/backend` | `yarn test test/service/reminder.service.test.ts --runInBand` | 运行指定提醒测试文件 |
| `apps/frontend` | `yarn build` | 构建前端静态资源 |
| `apps/frontend` | `yarn typecheck` | 单独执行 Vue/TypeScript 类型检查 |

前端 `yarn lint` 带有 `--fix`，会修改文件；不能把它当只读检查。前端构建也不等于类型检查或浏览器验收。

## Docker 分离式部署

使用现有[分离式 Compose](deployment/docker-compose.separated.yml)及其[环境模板](deployment/.env.separated.template)。该配置连接外部 MySQL，不会替你创建业务数据库。

```bash
# 从仓库根目录执行，只复制配置，不启动服务
cp deployment/.env.separated.template deployment/.env.separated
```

编辑环境文件和 Compose 中的镜像引用，完成以下配置后再启动：

1. 填入数据库连接、`JWT_SECRET`、首次管理员密码和限定的 `CORS_ORIGINS`。未启用真实通知前设置 `WECOM_ENABLED=false`。
2. `BACKEND_HOST` 必须能从前端容器访问。桥接网络中的 `localhost` 指前端容器自身，不是后端。容器内后端固定监听 8080；调整宿主机端口时同步核对前端使用的后端地址与端口。
3. 模板默认镜像标签是 `latest`。部署时将前后端固定到同一已验证提交对应的标签或各自 digest，不能仅凭 `latest` 或版本文字判断它们是一对。
4. 备份现有数据库和附件，核对新增实体字段所需迁移。初始化 SQL 不是每次升级都能重复执行的总迁移。

```bash
docker compose --env-file deployment/.env.separated -f deployment/docker-compose.separated.yml config --quiet
docker compose --env-file deployment/.env.separated -f deployment/docker-compose.separated.yml pull backend frontend
docker compose --env-file deployment/.env.separated -f deployment/docker-compose.separated.yml up -d backend frontend
docker compose --env-file deployment/.env.separated -f deployment/docker-compose.separated.yml ps
```

默认宿主机前端端口为 8000，后端为 8080；附件和日志分别使用 `backend_uploads`、`backend_logs` 命名卷。外部数据库不在这些卷内。不要用 `down -v` 作为常规更新步骤。

[GitHub Actions 镜像工作流](.github/workflows/docker-build-push.yml)分别发布前后端镜像，当前目标平台为 `linux/amd64`。镜像发布成功不表示生产服务器已经更新，也不表示两项独立作业构成一次原子发布。

## 提醒与订阅的实现边界

- 默认企业微信计划是工作日 09:00，表达式 `0 9 * * 1-5`。调度跟随后端进程时区，部署配置使用 `TZ=Asia/Shanghai`。自动推送使用 `WECOM_KIT_ID`；手动推送由认证后的套账上下文确定。
- Webhook 可配置完整的 `WECOM_WEBHOOK_URL`，或使用 `WECOM_WEBHOOK_KEY`。现有 Compose 只传递 key，使用完整 URL 时需显式补充对应环境变量。
- 订阅 `once/daily` 提醒依据生效续费记录的 `next_reminder_date`，不是仅根据主表到期日或 `remind_days_before` 判断。
- 当前续费主流程写入续费记录，不自动滚动主表 `current_expiry_date` 或 `next_reminder_start_date`。机器人里关于自动滚动的旧文案不能视为已实现能力。
- 未设置到期日不等于存在专用“永久订阅”状态。订阅费用空值的统计限制见[产品需求文档](docs/user-guide/PRD.md)。
- 缓存和推送互斥标记均在单个进程内，多实例并不自动获得共享失效或跨实例推送去重。

## 核心 API

除认证白名单与健康检查等接口外，业务请求需要 `Authorization: Bearer ...`。显式选择套账使用 `X-Kit-Id`，中间件检查格式与用户授权；具体跨套账查询和写入边界仍以对应控制器、服务校验为准。

| 方法与路径 | 用途 |
| --- | --- |
| `POST /api/v1/auth/login` | 登录 |
| `GET /api/v1/customers` | 客户列表 |
| `GET /api/v1/contracts` | 合同列表 |
| `POST /api/v1/contracts/:id/renew` | 确认续签 |
| `POST /api/v1/contracts/:id/non-renew` | 确认不续签 |
| `POST /api/v1/invoices/:id/void` | 作废发票 |
| `GET /api/v1/payments` | 分笔收款记录 |
| `GET /api/v1/statistics/dashboard` | 仪表板统计 |
| `POST /api/v1/statistics/cache/clear` | 清除统计缓存 |
| `POST /api/v1/subscriptions/:id/renewal-records` | 登记订阅续费 |
| `POST /api/v1/wecom/push` | 手动发送企业微信提醒 |
| `GET /api/v1/attachments/:attachmentId/download` | 下载附件 |

完整参数以 [controller 源码](apps/backend/src/controller/)和运行实例的 Swagger 为准，不能将界面隐藏按钮当成服务端授权。

## 运维与常见问题

```bash
# 查看健康信息中的数据库状态，不能只看 HTTP 是否返回 200
curl http://localhost:8080/health

# 查看分离式部署的服务日志
docker compose --env-file deployment/.env.separated -f deployment/docker-compose.separated.yml logs --tail 100 backend frontend
```

- 数据库连错时先确认运行模式，尤其是 `config.local.ts` 对环境变量的覆盖。升级出现缺列时核对目标库结构和迁移，不要打开 `synchronize` 让线上库自动改表。
- 统计不一致时先核对套账、筛选日期、发票是否作废、收款是否完成，再检查相关进程内缓存。
- 备份需覆盖外部 MySQL、附件卷及受保护的运行配置。仓库中的备份脚本不等于已经配置定时任务；真实密钥和环境文件不要提交到版本库。
- HTTPS 证书、TLS 策略、数据库备份与监控由部署环境配置，仓库应用代码不能证明这些措施已经在生产启用。

## 文档导航

| 文档 | 内容 |
| --- | --- |
| [文档索引](docs/README.md) | 当前阅读入口与历史文档边界 |
| [产品需求](docs/user-guide/PRD.md) | 当前实现、订阅限制及保留的历史规划 |
| [系统架构](docs/ARCHITECTURE.md) | 模块、调用关系、持久化与部署边界 |
| [数据库设计](docs/development/Database_Design.md) | 实际实体、字段与关联 |
| [业务状态关系](docs/user-guide/业务状态关系说明.md) | 履约、开票、收款和对账口径 |
| [业务流程图](docs/design/Flowchart.md) | 合同、分期、收款、续签和订阅流程 |
| [界面设计规范](docs/design/specs/Design_Spec.md) | 实际页面、组件及交互规则 |

## 历史版本与贡献

历史发布记录见 [CHANGELOG.md](CHANGELOG.md) 和仓库 Releases。历史 README 的版本号、完成清单与性能宣传不能代替当前实现或部署证据。

提交改动前核对套账边界、日期和金额口径，运行受影响模块的最小检查；修改业务行为时同步上述现有文档。问题反馈通过仓库 Issues，提交代码通过 Pull Request。

## 许可证

[包清单](package.json)的 `license` 字段标注为 MIT；当前仓库没有独立的 LICENSE 文件。

## English version

ProjectContractLedger tracks customers, contracts, invoice plans, invoices, installment receipts, reconciliations and external-service renewals. It uses Midway.js/Koa/TypeORM with a Vue 3 frontend.

Contract fulfillment and financial settlement are separate. Receipts are recorded manually; subscription renewals do not charge payment methods or automatically advance the subscription master expiry date. Statistics and reports currently use process-local caches, not Redis, and attachments use local storage, not MinIO.

Use the setup and deployment sections above together with the current architecture and design documents. Database migrations are explicit, no default admin password is provided, and a published image is not proof of a completed production deployment.
