# 数据库设计文档 - 客户合同管理系统

## 1. 文档范围与依据

本文按 2026-12-15 本地源码整理当前数据模型。表名、字段和关系以 [后端实体目录](../../apps/backend/src/entity/) 为准，业务口径以服务实现为准。本文不连接数据库，也不证明已部署数据库执行过哪些迁移。

旧版文档中的 MySQL 推荐方案、SQLite 单用户假设和示例 DDL 不再代表当前实现，因此改为可追溯的表清册。当前没有 `customer_invoice_infos`、`communications`、`reminders`、`payment_attachments` 或合同里程碑实体，不应据旧文档创建这些表。客户开票资料直接存于客户表；提醒由业务数据查询生成；分期开票由开票计划表达。

相关文档：[业务状态关系](../user-guide/业务状态关系说明.md)、[操作流程](../design/Flowchart.md)、[架构说明](../ARCHITECTURE.md)。

## 2. 数据库配置

[默认配置](../../apps/backend/src/config/config.default.ts) 使用 MySQL 和 TypeORM，数据库连接读取 `DB_HOST`、`DB_PORT`、`DB_USERNAME`、`DB_PASSWORD`、`DB_DATABASE`。默认数据库名为 `contract_ledger`，`synchronize: false`、`migrationsRun: false`，启动不会自动同步实体或运行迁移。连接池大小由 `DB_POOL_SIZE` 控制，默认 10；会话时区为 `+08:00`。

迁移文件分布于 [database/migrations](../../database/migrations/) 和 [后端 migrations](../../apps/backend/migrations/)。实体不是数据库现状的替代品，部署前应核对目标库结构和迁移执行记录；本文不提供可直接执行的建表或修复 SQL。

## 3. 表清册与主要字段

以下仅列出已读取的实体字段，不穷举 DDL。常规金额主要使用 `decimal(15,2)`；主键通常为 `id`，附件主键为 `attachment_id`。业务表按 `kit_id` 归属套账，但不是所有子表都有该列，例如合同附件、发票附件、对账明细依赖父记录确定归属。

### 3.1 套账、用户、客户与业务分类

| 表与实体来源 | 主要字段 | 关系与含义 |
| --- | --- | --- |
| [`kits`](../../apps/backend/src/entity/kit.entity.ts) | `id`、`name`、`code`、`description`、`status` | `code` 唯一；状态为 `active/inactive` |
| [`users`](../../apps/backend/src/entity/user.entity.ts) | `id`、`username`、`email`、`full_name`、`phone`、`role`、`status` | `username/email` 各自唯一；角色为 `admin/user`，状态为 `active/inactive` |
| [`user_kits`](../../apps/backend/src/entity/user-kit.entity.ts) | `id`、`user_id`、`kit_id`、`is_default`、`created_at` | 用户与套账的关联及默认套账；删除用户或套账时关联记录级联删除 |
| [`customers`](../../apps/backend/src/entity/customer.entity.ts) | `id`、`kit_id`、`name`、`contact_person`、`phone`、`email`、`address`、`tax_number`、`bank_account`、`bank_name`、`status`、`last_contract_end_date`、`notes`、`created_by` | 客户开票资料在本表；活跃度由合同驱动，不是人工禁用开关 |
| [`business_categories`](../../apps/backend/src/entity/business-category.entity.ts) | `id`、`kit_id`、`parent_id`、`name`、`sort_order`、`status`、`created_by` | `parent_id` 自关联，支持树形分类；状态为 `active/disabled`，父分类删除为 `RESTRICT` |

### 3.2 合同与合同关系

| 表与实体来源 | 主要字段 | 关系与含义 |
| --- | --- | --- |
| [`contracts`](../../apps/backend/src/entity/contract.entity.ts) | `id`、`kit_id`、`contract_number`、`customer_id`、`title`、`project_owner`、`description`、`total_amount`、`start_date`、`end_date`、`status`、`contract_type`、`business_category_id`、`terms`、`notes`、`created_by` | 合同编号唯一；关联客户、分类、发票、计划和附件。当前没有旧文档的 `currency/sign_date/effective_date` 字段 |
| 同上，续签字段 | `is_renewable`、`renewal_reminder_days`、`renewal_confirmed_at`、`previous_contract_id`、`non_renewal_reason`、`non_renewal_decided_by`、`non_renewal_decided_at` | 提醒天数枚举为 `5/30/60`；新合同通过 `previous_contract_id` 指向旧合同。确认续签只写确认时间，不自动创建新合同 |
| [`contract_relations`](../../apps/backend/src/entity/contract-relation.entity.ts) | `id`、`kit_id`、`source_contract_id`、`target_contract_id`、`relation_type`、`remarks`、`created_by` | 类型为 `main_operation/main_supplement/renewal/replacement/related`；这是显式合同关系表，不等于续签链指针 |

合同类型为 `main/maintenance/renewal/supplement/standalone`。持久化状态为 `draft/active/completed/cancelled/expired_non_renewed`；待生效、已到期等展示状态由日期派生，不是另增数据库枚举。详见 [合同生命周期工具](../../apps/backend/src/utils/contract-lifecycle.ts) 和 [合同服务](../../apps/backend/src/service/contract.service.ts)。

### 3.3 开票计划、发票与两类分摊

| 表与实体来源 | 主要字段 | 关系与含义 |
| --- | --- | --- |
| [`contract_invoice_plan`](../../apps/backend/src/entity/contract-invoice-plan.entity.ts) | `id`、`kit_id`、`contract_id`、`phase_name`、`pay_ratio`、`planned_amount`、`actual_invoiced_amount`、`planned_invoice_date`、`remind_days_before`、`status`、`first_reminded_at`、`last_reminded_at` | 表名为单数。`pay_ratio` 为 0–1；状态为 `pending/partial_invoiced/invoiced/cancelled/bad_debt` |
| [`invoices`](../../apps/backend/src/entity/invoice.entity.ts) | `id`、`kit_id`、`invoice_number`、`contract_id`、`amount`、`tax_rate`、`tax_amount`、`total_amount`、`issue_date`、`due_date`、`status`、`description`、`notes` | 编号唯一；金额区分未税额、税额和含税总额。状态为 `draft/sent/paid/overdue/cancelled/bad_debt` |
| 同上，异常处理字段 | `void_reason`、`voided_by`、`voided_at`、`bad_debt_amount`、`bad_debt_reason`、`bad_debt_handler`、`bad_debt_marked_at` | 作废与坏账独立记录，不通过普通编辑任意写入 |
| [`invoice_plan_allocations`](../../apps/backend/src/entity/invoice-plan-allocation.entity.ts) | `id`、`kit_id`、`invoice_id`、`plan_id`、`allocated_amount` | 发票与计划多对多，明确保存金额，支持一票多期和一期多票；`invoice_id + plan_id` 唯一，两个外键各有索引；发票删除级联，计划删除限制 |
| [`invoice_payment_allocations`](../../apps/backend/src/entity/invoice-payment-allocation.entity.ts) | `id`、`kit_id`、`invoice_id`、`payer_customer_id`、`allocated_amount`、`allocated_ratio` | 发票付款承担方分摊；`payer_customer` 关联客户。它不关联 `payment_id`，不是实际到款核销表 |

[计划分摊服务](../../apps/backend/src/service/invoice-plan-allocation.service.ts) 校验同合同、同套账及发票分摊总额不超过含税总额。计划已开票金额只累计状态不为 `draft/cancelled` 的有效发票分摊，金额变动、附件触发状态变化、作废及坏账处理均有重算路径。有效分摊全部来自坏账发票时，计划为 `bad_debt`；否则按累计金额判定未开票、部分开票、已开票，已取消计划不重算。

[付款承担方保存服务](../../apps/backend/src/service/invoice.service.ts) 按发票全量替换分摊，要求至少一个同套账客户、金额非负、比例为 0–100，分摊金额合计等于发票含税总额，比例合计等于 100%。不要把该百分比与计划的 0–1 比例混用。

### 3.4 到款与对账

| 表与实体来源 | 主要字段 | 关系与含义 |
| --- | --- | --- |
| [`payments`](../../apps/backend/src/entity/payment.entity.ts) | `id`、`kit_id`、`invoice_id`、`amount`、`payment_date`、`payment_method`、`reference_number`、`payer_customer_id`、`status`、`notes` | 每笔到款关联一张发票，允许多次部分到款；付款方可空并关联客户；状态为 `pending/completed/failed`，默认 `completed` |
| [`reconciliations`](../../apps/backend/src/entity/reconciliation.entity.ts) | `id`、`kit_id`、`reconciliation_number`、`invoice_id`、`invoice_amount`、`paid_amount`、`difference_amount`、`status`、`approval_status`、`difference_reason`、`notes`、`reconciled_by`、`reconciled_at`、`approved_by`、`approved_at` | 一张发票的对账记录；对账状态为 `matched/partial/overpaid/underpaid/unmatched`，审批为 `pending/approved/rejected` |
| [`reconciliation_details`](../../apps/backend/src/entity/reconciliation-detail.entity.ts) | `id`、`reconciliation_id`、`payment_id`、`payment_amount`、`payment_date`、`payment_method`、`reference_number`、`is_matched`、`notes` | 对账选中到款的金额、日期、方式及流水号快照 |

[到款服务](../../apps/backend/src/service/payment.service.ts) 创建时默认完成收款，金额须大于零且最多两位小数，付款方默认合同客户并校验同套账。超收需要显式确认。财务汇总只计 `completed`，不把 `pending/failed` 算作实收。对账和审批不等于银行支付接口，也不等于产生新到款。

### 3.5 附件

| 表与实体来源 | 主要字段 | 关系与含义 |
| --- | --- | --- |
| [`contract_attachments`](../../apps/backend/src/entity/contract-attachment.entity.ts) | `attachment_id`、`contract_id`、`file_name`、`file_path`、`file_type`、`file_size`、`uploaded_at` | 合同文件元数据 |
| [`invoice_attachments`](../../apps/backend/src/entity/invoice-attachment.entity.ts) | `attachment_id`、`invoice_id`、`file_name`、`file_path`、`file_type`、`file_size`、`uploaded_at` | 发票文件元数据；上传可触发草稿转已开票 |

文件路径不等于数据库内存储文件二进制。当前无独立到款附件实体，不能把付款流水号解释为附件。

### 3.6 独立订阅与续费

| 表与实体来源 | 主要字段 | 关系与含义 |
| --- | --- | --- |
| [`subscription_types`](../../apps/backend/src/entity/subscription-type.entity.ts) | `id`、`kit_id`、`name`、`code`、`is_default`、`sort_order`、`status`、`created_by` | 事项类型，状态为 `active/disabled`；实体注释将编码定义为套账内唯一，不据此假定目标库已建唯一索引 |
| [`subscription_records`](../../apps/backend/src/entity/subscription-record.entity.ts) | `id`、`kit_id`、`type_id`、`name`、`subject`、`provider`、`renewal_url`、`start_date`、`current_expiry_date`、`next_reminder_start_date`、`renewal_period_value`、`renewal_period_unit`、`remind_days_before`、`reminder_mode`、`fee`、`status`、`notes` | 独立事项，不要求关联合同或发票；状态为 `active/inactive`，周期单位为 `day/month/year` |
| 同上，负责人和历史兼容字段 | `owner_name`、`cc_names`、`owner_user_id`、`cc_user_ids`、`active_renewal_record_id`、`created_by`、`updated_by` | 当前支持手工负责人名称；用户 ID 和活跃记录指针仍在实体中，不能假定所有续费入口都会更新该指针 |
| [`subscription_renewal_records`](../../apps/backend/src/entity/subscription-renewal-record.entity.ts) | `id`、`subscription_id`、`kit_id`、`renewal_date`、`next_reminder_date`、`remind_days_before`、`reminder_mode`、`fee`、`renewal_method`、`status`、`remarks`、`operated_by` | 当前续费业务记录；状态为 `active/completed/voided`，费用为 `decimal(10,2)`；新建生效记录会将已有生效记录改为已完成 |
| [`subscription_renewal_logs`](../../apps/backend/src/entity/subscription-renewal-log.entity.ts) | `id`、`subscription_id`、`kit_id`、`previous_expiry_date`、`new_expiry_date`、`renewal_period_value`、`renewal_period_unit`、`operated_by`、`operated_at`、`remarks` | 保留旧续费日志模型及查询入口；当前登记续费写入 renewal records，不应声称每次同时写日志 |
| [`subscription_renewal_attachments`](../../apps/backend/src/entity/subscription-renewal-attachment.entity.ts) | `attachment_id`、`subscription_id`、`kit_id`、`renewal_log_id`、`renewal_record_id`、`attachment_type`、`file_name`、`file_path`、`file_type`、`file_size`、`uploaded_by`、`uploaded_at` | 支持旧日志与当前记录两种归属；类型为 `contract/invoice`，只是订阅文件分类，不自动生成业务合同或发票 |
| [`subscription_push_logs`](../../apps/backend/src/entity/subscription-push-log.entity.ts) | `id`、`subscription_id`、`kit_id`、`push_date`、`push_type`、`days_until_expiry`、`pushed_at` | 推送记录；类型枚举为 `reminder/overdue`。服务按订阅和推送日检查重复 |

[订阅服务](../../apps/backend/src/service/subscription.service.ts) 当前按启用事项的 `active` 续费记录筛选推送，使用该记录的 `next_reminder_date` 和 `reminder_mode`，不是仅凭事项表到期日推送。`daily` 从提醒日开始，`once` 按提醒日当天；事项停用后不进入筛选。推送日志实体字段与实际写入字段并非完全一致，部署数据库默认值及实际推送成功情况需另行核验。

## 4. 核心关系图

```mermaid
erDiagram
    users ||--o{ user_kits : accesses
    kits ||--o{ user_kits : contains
    kits ||--o{ customers : contains
    customers ||--o{ contracts : signs
    business_categories ||--o{ business_categories : parent
    business_categories o|--o{ contracts : classifies
    contracts o|--o{ contracts : previous_contract
    contracts ||--o{ contract_relations : source_or_target
    contracts ||--o{ contract_invoice_plan : schedules
    contracts ||--o{ invoices : bills
    contract_invoice_plan ||--o{ invoice_plan_allocations : receives
    invoices ||--o{ invoice_plan_allocations : allocates
    invoices ||--o{ invoice_payment_allocations : payer_shares
    customers ||--o{ invoice_payment_allocations : bears
    invoices ||--o{ payments : receives
    customers o|--o{ payments : payer
    invoices ||--o{ reconciliations : reconciles
    reconciliations ||--o{ reconciliation_details : snapshots
    payments ||--o{ reconciliation_details : selected
    contracts ||--o{ contract_attachments : files
    invoices ||--o{ invoice_attachments : files
    subscription_types ||--o{ subscription_records : classifies
    subscription_records ||--o{ subscription_renewal_records : renews
    subscription_records ||--o{ subscription_renewal_logs : legacy_logs
    subscription_records ||--o{ subscription_push_logs : pushes
    subscription_renewal_records o|--o{ subscription_renewal_attachments : files
    subscription_renewal_logs o|--o{ subscription_renewal_attachments : legacy_files
```

图中省略多数套账边及创建人边以便阅读。实体声明的多对一关系不等于数据库已有唯一业务约束，尤其续签链不能只根据图推断一对一约束。

## 5. 查询与金额口径

- 已开票口径排除 `draft/cancelled`；已作废票保留记录，但不进入有效开票、应收和计划累计。
- 实收为有效票下同套账的 `completed` 到款之和。每票待收为 `max(0, 含税总额 - 实收 - 坏账金额)`；超收单列为 `max(0, 实收 - 含税总额)`，不能用一票超收抵另一票欠款。
- 合同未开票额为 `max(0, 合同总额 - 有效开票总额)`，不是计划表剩余金额。计划剩余另按 `planned_amount - actual_invoiced_amount` 计算。
- 合同生命周期与财务结清分开。已结清不直接证明合同已完成，坏账减少应收但不增加实收。详见 [汇总工具](../../apps/backend/src/utils/invoice-summary.ts) 和 [合同财务统计](../../apps/backend/src/service/contract.service.ts)。
- 不使用旧版将发票、到款、附件直接多表连接后 `SUM` 的示例，以免一对多连接重复累计。应先按发票聚合到款，再汇总合同。

## 6. 一致性、索引与维护边界

发票作废、到款修改、计划重算和对账等写路径使用事务或发票/计划行锁，具体覆盖范围见各服务，不能扩写为全系统乐观锁或全量状态变更审计。当前明确声明的唯一约束包括用户账号/邮箱、套账编码、合同/发票/对账单号，以及计划分摊的发票与计划组合。其余索引以实体和迁移为准，不再列未实现的 `idx_customer_phone` 等建议索引为现状。

备份频率、保留周期、恢复目标及监控阈值属于部署策略，本文未验证，不将每日备份、自动恢复或主从复制写成既成功能。不要直接执行本文旧版的 SQLite `VACUUM` 建议。数据库变更须通过经审阅的 MySQL 迁移并单独核对目标环境。