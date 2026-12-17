# 客户合同管理系统 - 用户操作流程图

## 1. 范围与入口

以下按 2026-12-15 本地前后端实现整理，不把早期原型中的客户开票信息独立页、到款附件、里程碑或通用提醒已处理状态当成现有功能。相关说明：[业务状态关系](../user-guide/业务状态关系说明.md)、[数据库设计](../development/Database_Design.md)。

```mermaid
flowchart TD
    A[登录并选择有权限的套账] --> B[仪表盘]
    B --> C[客户与合同]
    B --> D[开票与开票计划]
    B --> E[到款与对账]
    B --> F[履约及财务提醒]
    B --> G[独立订阅管理]
    C --> H[客户详情及合同详情]
    D --> I[发票详情及附件]
    E --> J[到款详情及对账记录]
```

## 2. 客户管理

```mermaid
flowchart TD
    A[客户列表查询或新建] --> B[填写名称及联系人等资料]
    B --> C[填写税号和银行资料等开票信息]
    C --> D{保存成功}
    D -->|是| E[客户列表或详情]
    D -->|否| F[显示错误并修正输入]
    F --> B
    E --> G[创建关联合同]
```

客户开票资料保存在 [客户实体](../../apps/backend/src/entity/customer.entity.ts)，没有独立 `customer_invoice_infos` 表。客户活跃度由合同驱动，不是新业务的手工停用门禁。

## 3. 合同三步录入与后续维护

来源：[ContractForm.vue](../../apps/frontend/src/views/contracts/ContractForm.vue)、[合同服务](../../apps/backend/src/service/contract.service.ts)。

```mermaid
flowchart TD
    A[新建合同] --> B[第一步：合同用途]
    B --> C[选择主合同、运维、续签、补充或独立合同]
    C --> D[第二步：填写信息]
    D --> E[选择客户或沿用客户详情中的客户]
    E --> F{是否续签合同}
    F -->|是| G[选择旧合同并带入可复用资料]
    R[在原合同上点击续签此合同] --> G
    F -->|否| H[核对合同信息并填写新期限]
    G --> H
    H --> I{表单校验通过}
    I -->|否| D
    I -->|是| J[第三步：确认提交]
    J --> K[保存新合同及 previous_contract_id]
    K --> L{保存成功}
    L -->|否| M[错误提示并保留输入]
    M --> J
    L -->|是| N[返回合同列表]
    N --> O[打开详情或编辑]
    O --> P[维护附件、开票计划及合同关系]
```

新建时不是先上传合同附件再保存，附件维护需要已有合同 ID。编辑合同不强制重走新建向导。旧合同选项会排除自身及已被其他合同接续的记录；服务当前不按是否到期或完成筛选，表单提示不能视为完整约束。

合同展示结合持久化状态与日期区分待生效、履约中、已到期。财务结清与合同完成分开，具体自动完成条件见状态说明，不画成“所有发票付清立即完成”。

## 4. 开票、附件与完成保存

来源：[InvoiceForm.vue](../../apps/frontend/src/views/invoices/InvoiceForm.vue)、[发票 API](../../apps/frontend/src/api/invoice.ts)、[发票服务](../../apps/backend/src/service/invoice.service.ts)、[附件服务](../../apps/backend/src/service/invoice-attachment.service.ts)。

```mermaid
flowchart TD
    A[新建开票记录] --> B[选择合同并填写金额、税率及日期]
    B --> C[可选分配到一期或多期开票计划]
    C --> D{表单及分摊金额合法}
    D -->|否| B
    D -->|是| E[POST 创建发票]
    E --> F[保存为 draft 并返回发票 ID]
    F --> G[留在表单进入附件上传状态]
    G --> H[上传发票附件]
    H --> I[附件接口保存文件元数据并可转 sent]
    I --> J[继续核对或修改表单]
    G --> J
    J --> K[点击完成]
    K --> L[PUT 保存当前发票修改]
    L --> M{保存成功}
    M -->|是| N[返回发票列表]
    M -->|否| O[保留页面并处理错误]
    O --> J
```

“完成”不是只返回列表，也不是将发票改为已收款。没有附件也可保存，发票不因此自动变成 `sent`。已有发票编辑同样通过 PUT 保存。草稿分摊不计入计划已开票金额；附件触发状态变化后重算。

付款承担方分摊另存于 `invoice_payment_allocations`，金额合计须等于含税总额、比例合计为 100%；这不创建实际到款，也不同于上图的计划分摊。

## 5. 到款与部分收款

来源：[到款服务](../../apps/backend/src/service/payment.service.ts)。

```mermaid
flowchart TD
    A[新建到款并选择发票] --> B[输入金额、日期、方式及流水号]
    B --> C[选择实际付款方，默认合同客户]
    C --> D{正数金额且最多两位小数}
    D -->|否| B
    D -->|是| E{累计将超收}
    E -->|是| F[明确确认超收或返回修改]
    F -->|修改| B
    F -->|确认| G[保存 completed 到款]
    E -->|否| G
    G --> H[按该票 completed 到款合计重算]
    H --> I{达到含税总额}
    I -->|否| J[部分到款，继续跟进剩余应收]
    J --> A
    I -->|是| K[发票 paid，超收另列]
    K --> L[独立评估合同到期及完成条件]
```

修改和删除到款也会重算，发票可能从 `paid` 回到 `sent`。`pending/failed` 不计实收；这里是人工登记已到账款项，不是银行扣款或自动支付重试流程。无独立到款附件表。

## 6. 手动对账及反馈

来源：[ReconciliationList.vue](../../apps/frontend/src/views/reconciliations/ReconciliationList.vue)、[对账服务](../../apps/backend/src/service/reconciliation.service.ts)。

```mermaid
flowchart TD
    A[打开手动对账] --> B[提示先选择发票]
    B --> C[选择发票并清空旧支付选择]
    C --> D[显示正在加载支付记录]
    D --> E{是否仍为当前请求且弹窗未关闭}
    E -->|否| F[忽略迟到响应]
    E -->|是| G{加载成功}
    G -->|否| H[显示错误，禁用确认]
    H --> C
    G -->|是| I[只列出该票 completed 支付]
    I --> J{有可选记录}
    J -->|否| K[显示暂无已完成支付，禁用确认]
    J -->|是| L[勾选一笔或多笔支付]
    L --> M[可填写差异原因和备注]
    M --> N[确认对账，提交中禁止重复操作]
    N --> O{提交成功}
    O -->|否| P[显示失败，留在弹窗处理]
    P --> L
    O -->|是| Q[保存对账及明细，关闭弹窗并刷新列表统计]
```

切换发票会重新加载并递增请求标记，旧请求不能覆盖新选择。未选支付、加载中或加载失败时不可提交。服务端当前未完整重验所传支付 ID 的同票、同套账与完成状态，这些前端行为不应写成完整后端约束。

自动对账按发票已完成到款汇总。对账审批与收款状态分开。“核销差异”只更新对账状态，不等于发票坏账；“创建退款”当前未实际创建退款记录。

## 7. 发票作废与坏账

```mermaid
flowchart TD
    A[发票异常处理] --> B{处理类型}
    B -->|坏账| C[输入大于零且不超未收额的坏账金额及原因]
    C --> D[保存坏账字段并重算计划]
    D --> E[全部未收额坏账时状态为 bad_debt]
    E --> F[需要时撤销坏账并重算]
    B -->|作废| G[输入必填作废原因]
    G --> H{有坏账、已付或待处理及已完成收款}
    H -->|是| I[先撤销坏账或处理收款记录]
    I --> G
    H -->|否| J[保存 cancelled 及作废人和时间]
    J --> K[保留票和附件，停止后续修改与到款对账]
    K --> L[从有效开票及计划累计中排除]
```

来源：[作废服务](../../apps/backend/src/service/invoice.service.ts)、[坏账服务](../../apps/backend/src/service/bad-debt.service.ts)。坏账不删除原票，也不增加实收。

## 8. 履约提醒、续签确认与新合同

```mermaid
flowchart TD
    A[执行中合同进入履约提醒候选] --> B[结合到期日及续签设置生成提醒]
    B --> C[查看合同总额、实收、待收票和待开票计划]
    C --> D{业务决定}
    D -->|确认续签| E[记录 renewal_confirmed_at]
    E --> F[停止该续签提醒，未自动创建合同]
    F --> G[另行新建合同，选择续签用途]
    G --> H[关联旧合同并完成三步提交]
    H --> I[新合同通过 previous_contract_id 建立续签链]
    D -->|确认不续签| J[填写不续签原因]
    J --> K[旧合同转 expired_non_renewed]
    D -->|继续跟进| L[处理待开票计划或未收发票]
```

来源：[提醒服务](../../apps/backend/src/service/reminder.service.ts)、[合同服务](../../apps/backend/src/service/contract.service.ts)。确认续签与建新合同是两次独立操作；已有接续合同也会排除旧合同续签提醒。不续签不自动取消未收票。提醒由业务查询生成，不是通用提醒表的“已处理”写入。

## 9. 独立订阅续费

来源：[订阅详情](../../apps/frontend/src/views/subscriptions/detail.vue)、[订阅服务](../../apps/backend/src/service/subscription.service.ts)、[续费记录服务](../../apps/backend/src/service/subscription-renewal-record.service.ts)。

```mermaid
flowchart TD
    A[订阅管理新建事项] --> B[选择事项类型，填写主体、供应商和负责人等]
    B --> C[保存独立 subscription_records]
    C --> D[进入详情登记续费]
    D --> E[填写续费日期、费用、方式及下次提醒日期和模式]
    E --> F[原 active 续费记录改为 completed]
    F --> G[新增 active 续费记录]
    G --> H[可上传该次续费的合同或发票附件]
    G --> I[启用事项按生效续费记录筛选提醒]
    I --> J{daily 或 once 到达提醒条件且当日未推送}
    J -->|是| K[进入推送流程并记录推送日志]
    J -->|否| L[本次不推送]
```

该流程不依赖业务合同、业务发票或到款。当前登记续费写 `subscription_renewal_records`，旧 `subscription_renewal_logs` 仍保留查询模型，但不是每次续费的新写入目标。不能据旧设计假定续费会自动顺延事项到期日或自动记账。外部推送成功及目标库约束需要独立验证。