<template>
  <div class="page-container contract-detail" v-loading="loading">
    <div class="heading">
      <el-button link @click="goBack">← 返回</el-button>
      <h1 class="page-title">{{ contract?.title || '合同详情' }}</h1>
      <template v-if="contract">
        <el-tag :type="getStatusType(contract.lifecycle_status || contract.status)">{{ getStatusText(contract.lifecycle_status || contract.status) }}</el-tag>
        <span>{{ contract.contract_number }}</span>
      </template>
      <div class="actions">
        <el-button @click="editContract">编辑</el-button>
        <ContractRenewalButton
          v-if="contract && contract.id === contractId"
          :contract="contract"
        />
        <template v-if="showRenewalActions">
          <el-button type="success" title="仅记录续签意向，不创建新合同" @click="handleConfirmRenew"
            >仅确认续签意向</el-button
          >
          <el-button type="danger" @click="showNonRenewDialog = true"
            >确认不续签</el-button
          >
        </template>
      </div>
    </div>

    <template v-if="contract">
      <div class="meta">
        <b>{{ customerName(contract) || '-' }}</b>
        <span>业务分类：{{ contract.businessCategory?.name || '-' }}</span>
        <span>项目负责人：{{ contract.project_owner || '未填写' }}</span>
        <span>合同期限：{{ contract.start_date }} 至 {{ contract.end_date }}</span>
      </div>
      <el-alert
        v-if="contract?.lifecycle_status === 'conflict'"
        title="合同已标记完成，但结束日期尚未到。请核对合同期限和实际完成情况。"
        type="warning"
        :closable="false"
      />
      <section class="figures" aria-label="合同金额与收款进度">
        <div class="contract-total">
          <span><el-icon><Document /></el-icon> 合同总额</span>
          <strong>¥{{ formatCurrency(contract.total_amount) }}</strong>
        </div>
        <div class="amounts">
          <div>已开票 · {{ contract.invoiceCount ?? 0 }} 张<strong>¥{{ formatCurrency(contract.invoicedAmount ?? 0) }}</strong></div>
          <div>待开票<strong>¥{{ formatCurrency(contract.uninvoicedAmount ?? 0) }}</strong></div>
          <div class="rate" v-if="contract.total_amount > 0 && contract.invoicedAmount != null">
            开票率<progress aria-label="开票率" :max="contract.total_amount" :value="contract.invoicedAmount" />
            <b>{{ percentage.format(contract.invoicedAmount / contract.total_amount) }}</b>
          </div>
        </div>
        <div class="amounts receipts">
          <div>
            <el-link type="primary" @click="router.push(`/payments?contractId=${contract.id}`)">
              已收款<span v-if="contract.receiptCount != null"> · {{ contract.receiptCount }} 笔</span>
            </el-link>
            <strong>¥{{ formatCurrency(contract.paidAmount ?? 0) }}</strong>
            <small v-if="contract.paidAmount !== contract.invoicePaidAmount">含未开票收款，已关联发票 ¥{{ formatCurrency(contract.invoicePaidAmount ?? 0) }}</small>
          </div>
          <div>发票待收 · {{ dueCount }} 张<strong>¥{{ formatCurrency(contract.unpaidAmount ?? 0) }}</strong>
            <small v-if="contract.overpaidAmount">超收 ¥{{ formatCurrency(contract.overpaidAmount) }}</small>
          </div>
          <div class="rate" v-if="contract.invoicedAmount && contract.invoicePaidAmount != null">
            已开票回款率<progress aria-label="已开票回款率" :max="contract.invoicedAmount" :value="contract.invoicePaidAmount" />
            <b>{{ percentage.format(contract.invoicePaidAmount / contract.invoicedAmount) }}</b>
          </div>
        </div>
      </section>
      <div id="payments" ref="paymentsSection" class="ledger">
        <el-tabs v-model="activeTab">
          <el-tab-pane :label="`发票与收款  ${contract.invoices?.length ?? 0}`" name="invoices">
            <div class="receipt-actions">
              <div class="filters" v-if="contract.invoices?.length">
                <label><input type="radio" name="balance" value="all" checked />全部 {{ contract.invoices.length }}</label>
                <label><input type="radio" name="balance" value="due" />待收款 {{ dueCount }}</label>
                <label><input type="radio" name="balance" value="paid" />已结清 {{ contract.invoices.filter(i => balances.get(i.id)?.unpaidAmount === 0).length }}</label>
              </div>
              <LinkPayment :contract-id="contract.id" :contract-label="contract.title?.trim() || contract.contract_number" />
              <el-button @click="goToCreatePayment()">登记新收款</el-button>
              <label v-if="contract.invoices?.length"><input type="checkbox" checked /> 待收款优先</label>
              <el-button v-if="!contract.invoices?.length || (contract.uninvoicedAmount ?? 0) > 0" type="primary" @click="goToCreateInvoice">开票</el-button>
            </div>
            <div class="invoice-scroll" :key="contract.id">
              <div class="invoice-grid labels">
                <span>发票编号</span><span>发票状态</span><span>收款到期日</span>
                <span>票面金额（元）</span><span>已收金额（元）</span><span>待收金额（元）</span><span>操作</span>
              </div>
              <article v-for="invoice in contract.invoices" :key="invoice.id"
                :class="{ due: balances.get(invoice.id)?.unpaidAmount, paid: balances.get(invoice.id)?.unpaidAmount === 0 }">
                <div class="invoice-grid">
                  <div>
                    <el-link type="primary" @click="goToViewInvoice(invoice.id)">{{ invoice.invoice_number }}</el-link>
                    <small>开票日 {{ invoice.issue_date }}</small>
                  </div>
                  <div><el-tag :type="getInvoiceStatusType(invoice.status)">{{ getInvoiceStatusText(invoice.status) }}</el-tag></div>
                  <span>{{ invoice.due_date || '—' }}</span>
                  <span>{{ formatCurrency(invoice.total_amount) }}</span>
                  <span>{{ balances.has(invoice.id) ? formatCurrency(balances.get(invoice.id)?.paidAmount ?? 0) : '—' }}</span>
                  <span>{{ balances.has(invoice.id) ? formatCurrency(balances.get(invoice.id)?.unpaidAmount ?? 0) : '—' }}
                    <small v-if="balances.get(invoice.id)?.overpaidAmount">超收 ¥{{ formatCurrency(balances.get(invoice.id)?.overpaidAmount ?? 0) }}</small>
                  </span>
                  <div>
                    <el-button v-if="balances.get(invoice.id)?.unpaidAmount" link type="primary" @click="goToCreatePayment(invoice.id)">收款</el-button>
                    <el-button v-else link type="primary" @click="goToViewInvoice(invoice.id)">查看</el-button>
                  </div>
                </div>
                <details v-if="invoice.payments?.length" open>
                  <summary>分笔收款 · {{ invoice.payments.length }} 笔</summary>
                  <div v-for="payment in invoice.payments" :key="payment.id" class="receipt">
                    <el-link type="primary" @click="router.push(`/payments/${payment.id}`)">PAY-{{ payment.id }}</el-link>
                    <span>{{ payment.payment_date.slice(0, 10) }}</span>
                    <span>{{ getPaymentMethodText(payment.payment_method) }}</span>
                    <span>参考号：{{ payment.reference_number || '—' }}</span>
                    <b>¥{{ formatCurrency(payment.amount) }}</b>
                    <el-tag v-if="payment.status" :type="getPaymentStatusType(payment.status)">{{ getPaymentStatusText(payment.status) }}</el-tag>
                    <span v-else>—</span>
                  </div>
                </details>
              </article>
              <p class="no-match">暂无符合条件的发票</p>
            </div>
          </el-tab-pane>
          <el-tab-pane label="开票计划" name="plans">
            <ContractInvoicePlanPanel
              :contract-id="contractId"
              :contract-amount="safeNumber(contract.total_amount)"
              :plans="contract.invoice_plans || []"
              @updated="handlePlansUpdated"
            />
          </el-tab-pane>
          <el-tab-pane label="收款计划" name="paymentPlans" lazy>
            <ContractPaymentPlanPanel :key="contract.id" :contract-id="contract.id" :contract-label="contract.title?.trim() || contract.contract_number" />
          </el-tab-pane>
          <el-tab-pane label="合同资料" name="info">
            <h3>基本信息</h3>
            <div class="facts">
              <div>合同编号<b>{{ contract.contract_number }}</b></div>
              <div>合同用途<b>{{ contract.previous_contract_id ? '续签合同' : contract.is_renewable ? '可续签合同' : '一次性合同' }}</b></div>
              <div>业务分类<b>{{ contract.businessCategory?.name || '-' }}</b></div>
              <div>所属客户<b>{{ customerName(contract) || '-' }}</b></div>
              <div>项目负责人<b>{{ contract.project_owner || '未填写' }}</b></div>
              <div>创建时间<b>{{ formatDate(contract.created_at) }}</b></div>
              <div>开始日期<b>{{ contract.start_date }}</b></div>
              <div>结束日期<b>{{ contract.end_date }}</b></div>
              <div>续签提醒<b>{{ contract.renewal_reminder_days || '—' }}</b></div>
            </div>
            <h3>服务内容与合同条款</h3>
            <p>{{ contract.description || '-' }}</p>
            <p>{{ contract.terms || '-' }}</p>
            <p>备注：{{ contract.notes || '-' }}</p>
          </el-tab-pane>
          <el-tab-pane label="续签关系" name="relations">
            <ContractRelationPanel :timeline="contract.contractTimeline" @view="viewRelatedContract" />
          </el-tab-pane>
          <el-tab-pane :label="`合同附件  ${attachments.length}`" name="attachments">
            <AttachmentList :attachments="attachments" :loading="attachmentsLoading" attachment-type="contract"
              @delete="handleDeleteAttachment" @refresh="fetchAttachments">
              <FileUpload :upload-url="`/contracts/${contractId}/attachments`" @success="handleAttachmentUpload" @error="handleUploadError" />
            </AttachmentList>
          </el-tab-pane>
        </el-tabs>
      </div>
    </template>
    <!-- 确认不续签对话框 -->
    <el-dialog
      v-model="showNonRenewDialog"
      title="确认不续签"
      width="min(500px, 95vw)"
      :close-on-click-modal="false"
    >
      <el-form :model="nonRenewForm" label-width="100px">
        <el-form-item label="不续签原因" required>
          <el-input
            v-model="nonRenewForm.reason"
            type="textarea"
            :rows="4"
            placeholder="请输入不续签原因"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showNonRenewDialog = false">取消</el-button>
        <el-button
          type="danger"
          :loading="nonRenewLoading"
          @click="handleConfirmNonRenew"
        >
          确认不续签
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, computed, watch, nextTick } from "vue";
import { useRouter, useRoute } from "vue-router";
import { ElMessage, type TagProps } from "element-plus";
import { contractApi } from "@/api";
import { attachmentApi } from "@/api/attachment";
import { useKitStore } from "@/stores/kit";
import type { Contract } from "@/api/types";
import { matchesRecord, customerName } from "./labels";
import type { Attachment } from "@/api/attachment";
import FileUpload from "@/components/FileUpload.vue";
import AttachmentList from "@/components/AttachmentList.vue";
import ContractInvoicePlanPanel from "@/components/ContractInvoicePlanPanel.vue";
import ContractPaymentPlanPanel from "@/components/ContractPaymentPlanPanel.vue";
import LinkPayment from "@/views/payments/LinkPayment.vue";
import ContractRelationPanel from "@/components/ContractRelationPanel.vue";
import ContractRenewalButton from "@/components/ContractRenewalButton.vue";
const router = useRouter();
const route = useRoute();
const kitStore = useKitStore();

// 状态
const loading = ref(false);
const contract = ref<Contract>();
const attachments = ref<Attachment[]>([]);
const attachmentsLoading = ref(false);
const activeTab = ref('invoices');
const paymentsSection = ref<HTMLElement>();

watch([() => route.hash, () => contract.value?.id], async () => {
  if (contract.value?.id !== Number(route.params.id) || route.hash !== "#payments") return;
  activeTab.value = "invoices";
  await nextTick();
  paymentsSection.value?.scrollIntoView({ block: "start", inline: "nearest" });
}, { flush: "post" });

// 续签/不续签相关状态
const showNonRenewDialog = ref(false);
const nonRenewLoading = ref(false);
const nonRenewForm = ref({ reason: "" });

// 是否显示续签操作按钮：执行中 + 需要续签 + 已过期
const showRenewalActions = computed(() => {
  if (!contract.value) return false;
  const isExpired =
    contract.value.lifecycle_status === "expired";
  return (
    contract.value.status === "active" &&
    contract.value.is_renewable &&
    !contract.value.renewal_confirmed_at &&
    isExpired
  );
});

// 计算属性
const contractId = computed(() => Number(route.params.id));

// 安全转换为数字
const safeNumber = (value: any): number => {
  if (value === null || value === undefined || value === "") {
    return 0;
  }
  const num = Number(value);
  return isNaN(num) ? 0 : num;
};

// 发票统计信息
const balances = computed(() => new Map((contract.value?.invoiceStats ?? []).map((item) => [item.id, item])));
const dueCount = computed(() => contract.value?.invoiceStats?.filter(item => item.unpaidAmount > 0).length ?? 0);
const percentage = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 2 });

// 格式化货币
const currency = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatCurrency = (amount: number) => currency.format(amount);

// 格式化日期
const formatDate = (dateString: string) => {
  return new Date(dateString).toLocaleString("zh-CN");
};

// 获取状态类型
const getStatusType = (status: string) => {
  const statusMap: Record<string, TagProps["type"]> = {
    draft: "info",
    active: "success",
    pending: "info",
    expired: "warning",
    conflict: "danger",
    completed: "primary",
    cancelled: "danger",
    expired_non_renewed: "danger",
  };
  return statusMap[status] || "info";
};

// 获取状态文本
const getStatusText = (status: string) => {
  const statusMap: Record<string, string> = {
    draft: "草稿",
    active: "履约中",
    pending: "待生效",
    expired: "已到期",
    conflict: "日期待核对",
    completed: "已完成",
    cancelled: "已取消",
    expired_non_renewed: "已到期-不续签",
  };
  return statusMap[status] || status;
};

// 获取发票状态类型
const getInvoiceStatusType = (status: string) => {
  const statusMap: Record<string, TagProps["type"]> = {
    draft: "info",
    sent: "warning",
    paid: "success",
    overdue: "danger",
    cancelled: "primary",
    bad_debt: "danger",
  };
  return statusMap[status] || "info";
};

// 获取发票状态文本
const getInvoiceStatusText = (status: string) => {
  const statusMap: Record<string, string> = {
    draft: "草稿",
    sent: "已开票",
    paid: "已付款",
    overdue: "逾期",
    cancelled: "已作废",
    bad_debt: "坏账",
  };
  return statusMap[status] || status;
};

// 获取收款状态类型
const getPaymentStatusType = (status: string) => {
  const statusMap: Record<string, TagProps["type"]> = {
    pending: "warning",
    completed: "success",
    failed: "danger",
  };
  return statusMap[status] || "info";
};

// 获取收款状态文本
const getPaymentStatusText = (status: string) => {
  const statusMap: Record<string, string> = {
    pending: "待处理",
    completed: "已完成",
    failed: "失败",
  };
  return statusMap[status] || status;
};

// 获取支付方式文本
const getPaymentMethodText = (method: string) => {
  const methodMap: Record<string, string> = {
    cash: "现金",
    bank_transfer: "银行转账",
    check: "支票",
    credit_card: "信用卡",
    other: "其他",
  };
  return methodMap[method] || method;
};

// 获取合同详情
const fetchContract = async () => {
  try {
    loading.value = true;
    const kitId = kitStore.currentKitId;
    const id = contractId.value;
    if (!kitId) return;
    const response = await contractApi.getContractById(id);

    if (response.success && response.data && kitId === kitStore.currentKitId && id === contractId.value) {
      if (matchesRecord(response.data, id, kitId)) contract.value = response.data;
    }
  } catch (error) {
    console.error("Failed to fetch contract:", error);
    ElMessage.error("获取合同信息失败");
  } finally {
    loading.value = false;
  }
};

const handlePlansUpdated = async () => {
  // 计划保存后，刷新合同详情，拿到最新的 invoice_plans 与发票联动统计
  await fetchContract();
};

// 确认续签
const handleConfirmRenew = async () => {
  try {
    const response = await contractApi.confirmRenewal(contractId.value);
    if (response.success) {
      ElMessage.success("已确认续签");
      await fetchContract();
    }
  } catch (error: any) {
    ElMessage.error(error.message || "确认续签失败");
  }
};

// 确认不续签
const handleConfirmNonRenew = async () => {
  if (!nonRenewForm.value.reason) {
    ElMessage.warning("请填写不续签原因");
    return;
  }

  try {
    nonRenewLoading.value = true;
    const response = await contractApi.confirmNonRenewal(contractId.value, {
      reason: nonRenewForm.value.reason,
    });
    if (response.success) {
      ElMessage.success("已确认不续签");
      showNonRenewDialog.value = false;
      nonRenewForm.value.reason = "";
      await fetchContract();
    }
  } catch (error: any) {
    ElMessage.error(error.message || "确认不续签失败");
  } finally {
    nonRenewLoading.value = false;
  }
};

// 编辑合同
const editContract = () => {
  router.push(`/contracts/${contractId.value}/edit`);
};

// 跳转到开票页面
const goToCreateInvoice = () => {
  router.push(`/invoices/create?contractId=${contractId.value}`);
};

// 跳转到收款页面
const goToCreatePayment = (invoiceId?: number) => {
  router.push({ path: "/payments/create", query: { contractId: contractId.value, invoiceId } });
};

// 跳转到发票查看页面
const goToViewInvoice = (invoiceId: number) => {
  router.push(`/invoices/${invoiceId}`);
};

const viewRelatedContract = (id: number) => {
  router.push(`/contracts/${id}`);
};

// 返回上一页
const goBack = () => {
  router.go(-1);
};

// 获取附件列表
const fetchAttachments = async () => {
  try {
    attachmentsLoading.value = true;
    const response = await attachmentApi.getContractAttachments(
      contractId.value
    );

    if (response.success && response.data) {
      attachments.value = response.data;
    }
  } catch (error) {
    console.error("Failed to fetch attachments:", error);
    ElMessage.error("获取附件列表失败");
  } finally {
    attachmentsLoading.value = false;
  }
};

// 处理附件上传成功
const handleAttachmentUpload = (attachment: Attachment) => {
  attachments.value.unshift(attachment);
  ElMessage.success("附件上传成功");
};

// 处理上传错误
const handleUploadError = (error: any) => {
  console.error("Upload error:", error);
  ElMessage.error("附件上传失败");
};

// 删除附件
const handleDeleteAttachment = async (attachmentId: number) => {
  try {
    const response = await attachmentApi.deleteContractAttachment(
      contractId.value,
      attachmentId
    );

    if (response.success) {
      attachments.value = attachments.value.filter(
        (item) => item.attachment_id !== attachmentId
      );
      ElMessage.success("附件删除成功");
    } else {
      ElMessage.error(response.message || "删除失败");
    }
  } catch (error) {
    console.error("Delete error:", error);
    ElMessage.error("删除附件失败");
  }
};

// 组件挂载时获取数据
onMounted(() => {
  fetchContract();
  fetchAttachments();
});

watch([contractId, () => kitStore.currentKitId], async () => {
  contract.value = undefined;
  attachments.value = [];
  if (!kitStore.currentKitId) return;
  await fetchContract();
  await fetchAttachments();
});
</script>

<style scoped>
.contract-detail { min-width: 0; overflow-wrap: anywhere; color: var(--color-text-primary); font-size: 14px; }
.heading, .actions, .meta, .receipt-actions, .filters { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; color: var(--color-text-secondary); }
.heading .page-title { margin: 0; min-width: 0; white-space: normal; color: var(--color-text-primary); }
.actions { margin-left: auto; gap: 8px; }
.actions :deep(.el-button), .receipt-actions :deep(.el-button) { margin-left: 0; }
.meta { margin: 14px 0 24px; gap: 12px 22px; }
.meta b, .contract-total span { color: var(--color-primary); }
.figures, .ledger { background: white; border: 1px solid var(--color-border-base); border-radius: 14px; }
.ledger { padding: 22px; }
.figures, .facts { display: grid; color: var(--color-text-secondary); }
.figures { grid-template-columns: 1.1fr 2fr 2.1fr; overflow: hidden; margin-bottom: 20px; font-size: 13px; font-variant-numeric: tabular-nums; }
.contract-total { padding: 24px 20px; background: url('/ledger-wave.svg') center bottom / 100% 36% no-repeat, linear-gradient(115deg,#faf9ff,#eeebff); }
.contract-total .el-icon { vertical-align: middle; }
.figures strong, .facts b { display: block; color: var(--color-text-primary); margin-top: 8px; font-weight: 600; }
.figures strong { font-size: clamp(16px, 1.42vw, 23px); }
.contract-total strong { font-size: clamp(19px, 1.73vw, 27px); color: #302658; }
.amounts { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); padding: 0 5%; margin-block: 24px; gap: 18px 8px; }
.amounts + .amounts { border-left: 1px solid var(--color-border-base); }
.receipts strong { color: var(--color-success); }
.receipts div:nth-child(2) strong, .due .invoice-grid > :nth-child(6) { color: var(--color-danger); }
.rate { --tone: var(--color-primary); grid-column: 1/-1; align-self: end; display: flex; align-items: center; gap: 12px; }
.receipts .rate { --tone: var(--color-success); }
.rate b { color: var(--tone); }
.rate progress { flex: 1; min-width: 0; height: 8px; accent-color: var(--tone); }
@media (max-width: 1160px) {
  .figures { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .contract-total { grid-column: 1 / -1; padding-block: 15px; background-size: 40% 65%, cover; background-position: right bottom; }
}
.ledger { padding-top: 6px; }
.ledger :deep(.el-tabs__item) { height: 54px; font-size: 15px; }
.ledger :deep(.el-tabs__nav-wrap::after) { height: 1px; }
.facts { grid-template-columns: repeat(3,minmax(0,1fr)); gap: 20px; padding-bottom: 24px; border-bottom: 1px solid var(--color-border-base); }
h3 { font-size: 17px; }
p { white-space: pre-wrap; line-height: 1.85; }
.receipt-actions { margin: 4px 0 18px; }
.filters { margin-right: auto; gap: 3px; padding: 3px; background: #f2f4fa; border-radius: 9px; }
.filters label { padding: 7px 12px; cursor: pointer; }
.filters input { position: absolute; opacity: 0; }
.filters label:focus-within { outline: 2px solid var(--color-primary); }
.filters label:has(:checked) { background: white; border-radius: 7px; color: var(--color-primary); font-weight: 600; }
input { accent-color: var(--color-primary); }
.invoice-scroll { display: flex; flex-direction: column; overflow-x: auto; font-variant-numeric: tabular-nums; }
.invoice-scroll article, .labels { min-width: 870px; }
.invoice-grid, .receipt { display: grid; grid-template-columns: 1.35fr 1fr 1fr repeat(3,1.2fr) 70px; gap: 10px; align-items: center; padding: 16px 12px; }
.invoice-grid > :nth-child(n+4) { text-align: right; }
.labels { background: #f5f7fb; color: var(--color-text-secondary); padding-block: 12px; font-size: 13px; order: -2; }
article { border-bottom: 1px solid var(--color-border-base); }
small { display: block; color: var(--color-text-secondary); margin-top: 5px; }
details { background: #f7f9fd; padding: 12px 18px; margin-bottom: 12px; font-size: 13px; }
summary { cursor: pointer; font-weight: 600; }
.receipt { grid-template-columns: 1fr 1.6fr 1fr 2fr 1.3fr auto; padding: 14px 0 2px; justify-items: start; }
.no-match { text-align: center; color: var(--color-text-secondary); }
.receipt-actions:has([type=checkbox]:checked) + .invoice-scroll .due { order: -1; }
.receipt-actions:has([value=due]:checked) + .invoice-scroll article:not(.due),
.receipt-actions:has([value=paid]:checked) + .invoice-scroll article:not(.paid),
.receipt-actions:has([value=due]:checked) + .invoice-scroll .due ~ .no-match,
.receipt-actions:has([value=paid]:checked) + .invoice-scroll .paid ~ .no-match,
.receipt-actions:has([value=all]:checked) + .invoice-scroll .no-match { display: none; }
@media (max-width: 768px) {
  .facts { grid-template-columns: 1fr; }
  .ledger { padding: 12px; }
  .figures { grid-template-columns: minmax(0,1fr); }
  .amounts + .amounts { border: none; margin-top: 0; }
}
</style>
