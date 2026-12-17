# 客户合同管理系统设计规范

## 1. 文档范围

本规范记录当前工作树的界面与交互实现，核对日期为 2026-12-15。前端已是 Vue 3 应用，不再以早期 Tailwind CSS / FontAwesome 静态原型为开发依据。源码中的页面、组件和样式是当前行为的依据，历史方案不代表已实现能力。

此前界面检查仅覆盖 1280px、1440px 桌面宽度。本次只核对源码，没有重新运行浏览器验收；现有响应式样式不等于移动端验收通过，也不代表获得 WCAG 或全站可访问性认证。

## 2. 技术与视觉来源

### 2.1 组件和样式约定

- 使用 Vue 3、TypeScript、Vue Router、Pinia 和 Element Plus。表单、表格、弹窗、步骤条、树、分页和通知复用 Element Plus 组件。
- 图标来自 `@element-plus/icons-vue`，在入口统一注册，也有页面按需导入。图标使用 `el-icon`，不使用 FontAwesome 类名。
- [入口文件](../../../apps/frontend/src/main.ts)先加载 Element Plus 默认样式，再依次加载 `design-system.css`、`element-theme.css`、`index.css`、`page.css`、`animations.css`、`print.css`。订阅页面额外引入 `subscription.css`，页面局部差异保留在 SFC 的 `scoped` 样式中。
- 颜色、字号、间距、圆角优先使用 CSS 自定义属性。现有少量工具类不代表项目采用 Tailwind，不能据此引入第二套主题。

### 2.2 当前视觉变量

| 项目 | 当前来源与数值 |
| --- | --- |
| 主色 | `--color-primary: #533afd`，悬停色 `--color-accent-hover: #4434d4` |
| 主要 / 常规 / 次要文本 | `#0d253d` / `#273951` / `#64748d` |
| 页面 / 卡片 / 边框 | `#f6f9fc` / `#ffffff` / `#e3e8ee` |
| 基础字体 | IBM Plex Sans，回退到系统字体、PingFang SC、Microsoft YaHei；外部字体加载失败时使用回退字体 |
| 全局正文字号 | 15px；Element Plus 基础字号单独配置为 14px |
| 常用字号 | 12px、14px、15px、18px、20px、24px |
| 间距 | 4px 基础单位，常用 8px、12px、16px、20px、24px、32px |
| 圆角 | 输入框 6px，基础 8px，大卡片 12px |

应用语义色与 Element Plus 组件色分开定义。例如应用成功色为 `#22c55e`，Element Plus 成功色仍为 `#67c23a`；不能把一组色值写成全站所有状态的实际颜色。状态必须同时显示文字。

来源：[设计变量](../../../apps/frontend/src/styles/design-system.css)、[Element Plus 主题映射](../../../apps/frontend/src/styles/element-theme.css)、[全局样式](../../../apps/frontend/src/styles/index.css)、[页面样式](../../../apps/frontend/src/styles/page.css)。

## 3. 导航、身份与套账范围

### 3.1 当前页面

登录后采用顶部身份栏、左侧菜单和主内容区。菜单使用浅色背景，不是旧原型中的深蓝侧栏。完整路径以[路由配置](../../../apps/frontend/src/router/index.ts)为准。

| 页面 | 路由 |
| --- | --- |
| 登录 / 注册弹窗 | `/login` |
| 仪表板 | `/dashboard` |
| 业务类型树 | `/business-categories` |
| 客户列表、新建、详情、编辑 | `/customers`、`/customers/create`、`/customers/:id`、`/customers/:id/edit` |
| 合同列表、新建、详情、编辑 | `/contracts`、`/contracts/create`、`/contracts/:id`、`/contracts/:id/edit` |
| 发票列表、新建、详情、编辑 | `/invoices`、`/invoices/create`、`/invoices/:id`、`/invoices/:id/edit` |
| 支付列表、新建、详情、编辑 | `/payments`、`/payments/create`、`/payments/:id`、`/payments/:id/edit` |
| 发票对账 / 对账详情 | `/reconciliations`、`/reconciliations/:id` |
| 报表中心 | `/reports`，内含合同、发票、支付、对账、财务汇总标签页 |
| 订阅台账 / 详情 | `/subscriptions`、`/subscriptions/:id` |
| 用户、套账、设置 | `/user-list`、`/kits`、`/settings` |
| PDF 预览 | `/simple-pdf-preview`，旧入口 `/pdf-preview` 仅作链接转换或错误提示 |

`/pdf-test` 是现存诊断路由，不是业务菜单或公开附件访问承诺。根路径跳转仪表板，未知路径显示不存在页面。业务页使用登录守卫，未登录或令牌失效时转入带 `redirect` 参数的登录页。

### 3.2 身份和安全边界

- 顶栏显示登录用户的 `full_name`，套账选择器显示业务数据范围。登录身份、业务负责人和数据所属套账是不同概念，页面不得将它们混作同一字段。
- 具体套账使用 `X-Kit-Id` 请求头；后端校验正整数、登录身份和该用户的套账访问权。未指定时使用用户默认套账。
- 多套账用户可选择“全部套账”。前端此时不发 `X-Kit-Id`，支持跨套账查询的接口另传 `viewAll`。不能把这个选项理解为每个页面都会聚合全部数据，更不能理解为绕过授权的全局写入范围。订阅接口仍按后端当前套账查询。
- 切换套账时，详情或编辑路由先回对应列表，再刷新页面，避免旧对象与新范围混在一起。
- 套账“用户授权”弹窗宽度为 `min(720px, calc(100vw - 32px))`，左右穿梭框区分未授权和已授权用户，支持筛选。弹窗尺寸不等于权限校验，后端仍负责访问判断。

来源：[主布局](../../../apps/frontend/src/layouts/MainLayout.vue)、[套账状态](../../../apps/frontend/src/stores/kit.ts)、[请求拦截器](../../../apps/frontend/src/api/config.ts)、[套账中间件](../../../apps/backend/src/middleware/kit.middleware.ts)、[套账授权页面](../../../apps/frontend/src/views/kits/KitList.vue)。

## 4. 数据关系与状态表达

当前业务主链为客户 → 合同 → 发票 → 支付。一张发票可以有多笔支付，支付通过发票关联到合同；实际付款方可另关联客户。合同开票计划与发票之间使用分摊记录，不要求一张发票只对应一期计划。

客户的税号、银行名称、账号是客户实体上的字段。当前没有旧原型所写的独立 `InvoiceInfo` / `CustomerInvoiceInfo` 实体、一个客户多套开票资料及默认开票资料选择流程。

合同详情展示项目负责人、生命周期状态、关联时间线、发票与收款、开票计划和附件。生命周期状态与开票/回款进度分开表达，不能仅用一个“已完成”标签代表财务结清。发票状态枚举为 `draft`、`sent`、`paid`、`overdue`、`cancelled`、`bad_debt`；支付状态为 `pending`、`completed`、`failed`，不是旧原型的邮寄/签收状态链。

合同财务筛选使用“剩余待开票”，内部值保留 `partial_invoice`。选中时显示“已开票部分已结清，剩余合同金额尚未开票。”；它与有效已开票金额为零的“待开票”区分。已有发票仍有待收余额时优先显示“待收款”，不改变金额计算与筛选规则。

来源：[客户实体](../../../apps/backend/src/entity/customer.entity.ts)、[合同实体](../../../apps/backend/src/entity/contract.entity.ts)、[发票实体](../../../apps/backend/src/entity/invoice.entity.ts)、[支付实体](../../../apps/backend/src/entity/payment.entity.ts)、[合同详情](../../../apps/frontend/src/views/contracts/ContractDetail.vue)。金额汇总口径另见[架构说明](../../ARCHITECTURE.md)，不要用本页的标签颜色反推会计口径。

## 5. 合同录入和关联跳转

### 5.1 三步向导

新建合同分“合同用途 → 填写信息 → 确认提交”。用途包括主合同、运维合同、补充协议、续签合同、独立合同；编辑模式不显示三步向导。录入页包含客户、业务分类、标题、项目负责人、描述、金额、日期、续签配置及条款等字段。

从客户详情新建时自动选中该客户。选择“续签合同”后，在客户下方选择旧合同。也可以从合同列表、合同详情或客户合同历史点击“续签此合同”，直接进入填写页。只带入同客户、同套账且尚未接续的原合同；来源不可用时提示重新选择，不代选其他合同。

新建续签合同时，自动带入标题、项目负责人、业务分类、描述、金额、条款和续签设置。换选或清空来源时只更新未手工修改的预填值。新期限和备注单独填写，不复制旧编号、附件、发票、开票计划或收款记录。编辑已有合同只调整关联，不覆盖合同内容。

选择器以数字 ID 或 `null` 作为 `v-model`，`change` 同时返回 ID 和对应对象。`CustomerSelect` 可按活跃合同或未收清发票筛选，`ContractSelect` 接收 `customerId` 限定客户；合同变更时应同步处理关联数据，不能只替换显示文本。`KitSelect` 同样返回套账 ID 与对象，默认可自动选择当前套账，但它不替代页面和接口的范围控制。组件接口见[客户选择器](../../../apps/frontend/src/components/CustomerSelect.vue)、[合同选择器](../../../apps/frontend/src/components/ContractSelect.vue)、[套账选择器](../../../apps/frontend/src/components/KitSelect.vue)。

保存失败时保留当前输入并提示重试；成功后返回合同列表。没有据此承诺通用撤销、自动草稿、审批或富文本编辑器。

来源：[合同表单](../../../apps/frontend/src/views/contracts/ContractForm.vue)、[合同 API](../../../apps/frontend/src/api/contract.ts)、[客户选择器](../../../apps/frontend/src/components/CustomerSelect.vue)。

### 5.2 财务入口与原生链接

- 合同列表“去开票”进入 `/invoices/create?contractId=…`；“去收款”进入 `/contracts/:id#payments`，先选择对应发票。
- 合同详情在对应合同加载完成后识别 `#payments`，切回“发票与收款”标签并滚动到该区域。不能在旧合同数据仍显示时直接滚动冒充目标已就绪。
- 从某张发票发起收款，进入 `/payments/create?invoiceId=…`。开票计划入口还可传递 `planId`、`amount`、`issueDate` 预填信息。
- 合同卡片的编号/标题、时间线的编号/标题使用 `router-link`，保留键盘聚焦、复制链接和浏览器新标签页能力。卡片空白区域点击与编辑、开票、收款、删除按钮仍各有独立事件，链接阻止冒泡避免重复导航。

来源：[合同列表](../../../apps/frontend/src/views/contracts/ContractList.vue)、[合同详情](../../../apps/frontend/src/views/contracts/ContractDetail.vue)、[合同卡片](../../../apps/frontend/src/components/ContractCard.vue)、[合同时间线](../../../apps/frontend/src/components/ContractTimeline.vue)、[开票表单](../../../apps/frontend/src/views/invoices/InvoiceForm.vue)。

## 6. 发票、付款方与手动对账

### 6.1 发票保存流程

1. 新建页先选客户和合同，再填写金额、税率、日期、描述、备注及可选计划分摊。分摊合计不得超过发票总额。
2. 点击“保存”后先锁定提交状态再校验，按钮显示“保存中...”。处理中、加载中或发票已作废时禁用提交，处理函数也拒绝重复进入。
3. 新建成功且返回发票 ID 后留在当前页，切入可上传附件的编辑状态，主按钮改为“完成”。“完成”会更新这张已创建发票，再返回列表，不是再次创建一张发票。
4. 接口失败保留输入，不进入成功分支。统一请求层显示业务或网络错误；提交结束释放锁，可修正后重试。新建成功但未返回 ID 时直接回列表。
5. 附件区只在编辑状态或新建保存取得 ID 后显示。附件上传、删除有独立反馈，不能把发票记录保存成功当作附件已上传。

来源：[发票表单](../../../apps/frontend/src/views/invoices/InvoiceForm.vue)、[请求错误处理](../../../apps/frontend/src/api/config.ts)、[附件列表](../../../apps/frontend/src/components/AttachmentList.vue)。

### 6.2 付款方身份

支付录入区分合同客户付款和其他公司代付。支付详情同时显示“合同客户”与“实际付款方”。实际付款方优先使用返回的付款方客户名称；没有独立付款方或其 ID 与合同客户一致时回退合同客户。若记录明确指定其他付款方但名称未返回，显示该客户 ID 的缺失提示，不能伪装成合同客户付款。

来源：[支付表单](../../../apps/frontend/src/views/payments/PaymentForm.vue)、[支付详情](../../../apps/frontend/src/views/payments/PaymentDetail.vue)。

### 6.3 手动对账的异步状态

手动对账弹窗区分未选择发票、加载中、请求失败、没有已完成支付、可选择支付、正在提交。只有选定发票、成功加载且选中至少一笔 `completed` 支付时可提交；加载或失败状态不能提交。

切换发票立即清空已选支付和旧候选。每次查询递增请求序号，只接受当前序号且弹窗仍打开的结果，避免后返回的旧请求覆盖新发票。重新打开弹窗也使旧查询失效。提交时禁用表单和取消按钮，成功后关闭并刷新列表与统计；失败保留本次选择并显示错误。

来源：[发票对账页面](../../../apps/frontend/src/views/reconciliations/ReconciliationList.vue)。

## 7. 报表与长内容

- 报表中心只挂载当前标签页。查询时摘要卡片、图表和趋势表传递各自的加载状态。
- `ReportTable` 在表格 `empty` 插槽内显示唯一空态，且加载期间不显示“暂无数据”。`ReportChart` 同样区分加载与空数据，保留图表容器高度，避免两个空态叠加。
- `ReportFilter` 的时间维度支持日、月、季度、年；桌面选择区宽 150px，内部选择器宽 100%，可显示“按季度”等完整标签。趋势表周期列宽 150px，数量列通常为 120px。列定义支持 `width` 与 `minWidth`，不把所有维度列压成固定窄列。
- 业务类型树的长名称单行省略并通过 `title` 保留全文。节点内容最小宽 440px，树容器允许横向滚动；操作区不压缩。悬停、节点聚焦或节点内控件获得焦点时显示操作按钮，不仅依赖鼠标悬停。

来源：[报表入口](../../../apps/frontend/src/views/reports/ReportIndex.vue)、[报表筛选](../../../apps/frontend/src/components/ReportFilter.vue)、[报表表格](../../../apps/frontend/src/components/ReportTable.vue)、[报表图表](../../../apps/frontend/src/components/ReportChart.vue)、[合同报表列定义](../../../apps/frontend/src/views/reports/ContractReport.vue)、[业务类型树](../../../apps/frontend/src/views/business-categories/BusinessCategoryTree.vue)。

## 8. 登录与 PDF 预览

登录页使用可见的“用户名”“密码”表单标签，不以占位符代替字段名称；登录按钮显示处理中状态。全局 `:focus-visible` 使用主色轮廓。上述细节是现有支持，不是全站键盘或读屏验收结论。

PDF 预览分以下状态：

- `/simple-pdf-preview` 只接受正整数 `attachmentId`，`type` 支持 `contract`、`invoice`。无有效 ID 显示错误和返回入口，不启动附件加载。
- 查看器先显示加载状态，接口返回有效 Base64 后创建 Blob URL 并以 iframe 显示。失败显示错误和重试，不把“请求结束”当作 PDF 成功呈现；卸载时释放 Blob URL。
- 关闭预览时，有 opener 则关闭窗口；否则有站内后退记录则返回；直接进入且无历史时回发票或合同列表。
- 旧 `/pdf-preview` 仅解析旧链接中的附件 ID 和类型，成功转换到新入口；无法解析时提示重新从附件打开，并提供返回工作台。
- `/pdf-test` 分别显示获取成功信息、数据元信息或错误。页面现有“无认证模式”标题不代表后端允许匿名取附件；实际附件请求仍通过统一 API 客户端发送认证信息。

来源：[登录页](../../../apps/frontend/src/views/Login.vue)、[新预览入口](../../../apps/frontend/src/views/SimplePdfPreview.vue)、[查看器](../../../apps/frontend/src/components/SimplePdfViewer.vue)、[旧入口](../../../apps/frontend/src/views/PdfPreview.vue)、[诊断页](../../../apps/frontend/src/views/PdfTestPage.vue)、[附件 API](../../../apps/frontend/src/api/attachment.ts)。

## 9. 订阅台账与续费登记

### 9.1 页面结构

订阅列表提供事项/主体/备注搜索、启用状态筛选、分页、新建、编辑、查看及启停确认。列表同时显示事项类型、主体、服务商、负责人、当前到期日、提醒日、费用和状态，备注通过展开行查看。

详情展示订阅设置、起始日期与时长、本期登记费用、续费记录和按年/月费用统计。本期登记费用不是累计支出。负责人姓名是手工业务字段，不要求必须是系统账号。当前到期日可空，页面显示未设置，不存在已核实的“永久订阅”专用状态。

续费登记独立保存日期、下次提醒时间、提前天数、`daily` / `once`、费用、续费方式、备注。续费方式为 HTTP(S) 链接时才显示外部链接，使用新窗口及 `noopener noreferrer`；其他内容按普通文本展示。每条记录可展开合同/发票附件，一次只展开一条，附件加载结果只写入仍对应的展开行。

来源：[订阅列表](../../../apps/frontend/src/views/subscriptions/index.vue)、[订阅详情](../../../apps/frontend/src/views/subscriptions/detail.vue)、[时长格式化](../../../apps/frontend/src/utils/subscription-duration.ts)、[订阅样式](../../../apps/frontend/src/styles/subscription.css)。

### 9.2 当前模型与限制

- 订阅是外部服务事项台账，不是本系统的付费授权、在线支付或自动扣费系统。费用和续费方式由操作者登记。
- 当前详情页的“续费记录”调用 `renewal-records` 接口。新增生效记录会将既有生效记录转为 `completed`，记录状态还有 `voided`。登记成功后再上传所选合同/发票附件，附件失败不表示续费记录未保存。
- 主表 `current_expiry_date`、`next_reminder_start_date` 与续费记录 `next_reminder_date` 是分开的字段。当前续费记录服务不按续费周期自动滚动主表到期日，删除记录也不能视为自动回滚主表到期日。
- 企业微信订阅候选来自启用订阅的生效续费记录。`daily` 从该记录的 `next_reminder_date` 起持续成为候选，`once` 仅在该日期当天成为候选，按订阅和日期查推送日志避免同日重复。当前查询未用 `remind_days_before` 从主表到期日反推提前日期，不能按字段名称承诺“到期前 N 天自动提醒”。
- 页面有未填费用提示，但费用统计不能替代财务对账。当前统计转换 `Number(null)` 会将空费用视作 0，交易笔数仍可能包含此类记录，不能把提示文案当作严格排除证明。

来源：[订阅实体](../../../apps/backend/src/entity/subscription-record.entity.ts)、[订阅 API](../../../apps/frontend/src/api/subscription.ts)、[订阅服务](../../../apps/backend/src/service/subscription.service.ts)、[续费记录服务](../../../apps/backend/src/service/subscription-renewal-record.service.ts)、[订阅控制器](../../../apps/backend/src/controller/subscription.controller.ts)、[企业微信服务](../../../apps/backend/src/service/wecom.service.ts)。提醒实际送达仍依赖部署配置、调度和发送成功，本次未核验运行环境。

## 10. 后续修改的验收边界

修改界面时保留可见标签、原生链接、明确错误反馈、重复提交保护、加载/空态区分和真实数据范围。优先复用当前组件的 `v-model`、`change` 事件及 CSS 变量，不通过新增假数据或写死客户资料补齐视觉效果。

桌面回归应覆盖 1280px 与 1440px、长名称/长备注、切换套账、深链接直接进入、成功/失败/空数据及连续操作。移动端、所有浏览器兼容性、全站对比度与辅助技术支持需要各自独立证据，不能由本规范推定通过。