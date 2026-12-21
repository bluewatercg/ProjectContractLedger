<template>
  <div class="page-container">
    <div class="page-header">
      <div class="identity">
        <h2 class="page-title">{{ invoice?.invoice_number || '发票详情' }}
          <el-tag v-if="invoice" :type="getStatusType(invoice.status)">{{ getStatusText(invoice.status) }}</el-tag>
        </h2>
        <p v-if="invoice">{{ (linkedContract && customerName(linkedContract)) || '客户信息不可用' }} · {{ contractLabel(linkedContract) }} · 开票日：{{ invoice.issue_date }}</p>
      </div>
      <div class="actions">
        <el-button link @click="goBack">返回</el-button>
        <el-button v-if="!isVoided" @click="editInvoice">编辑</el-button>
        <template v-if="invoice && !isVoided && invoice.status !== 'draft'">
          <LinkPayment :contract-id="invoice.contract_id" :invoice-id="invoice.id"
            :contract-label="linkedContract?.title?.trim() || linkedContract?.contract_number" />
          <el-button type="primary" @click="createPayment">登记收款</el-button>
        </template>
        <el-dropdown v-if="!isVoided" trigger="click">
          <el-button :loading="voidLoading">更多</el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item v-if="canMarkBadDebt" @click="showBadDebtDialog = true">标记坏账</el-dropdown-item>
              <el-dropdown-item v-if="hasBadDebt" @click="handleUndoBadDebt">撤销坏账</el-dropdown-item>
              <el-dropdown-item :disabled="!canVoidInvoice || voidLoading" :title="!canVoidInvoice ? voidDisabledReason : ''" @click="handleVoidInvoice">作废</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </div>
    <div v-loading="loading" class="invoice-body">
      <section v-if="invoice" class="summary">
        <div>发票总额<strong>¥{{ formatCurrency(invoice.total_amount) }}</strong>含税金额</div>
        <div>已收款<strong class="paid">¥{{ formatCurrency(getPaidAmount()) }}</strong>{{ getPaidAmount() ? '已到账' : '尚未到账' }}</div>
        <div>{{ overpaidAmount ? '超收款' : '待收款' }}<strong>¥{{ formatCurrency(overpaidAmount || unpaidAmount) }}</strong>{{ invoice.status === 'paid' ? '已结清' : invoice.due_date ? `${invoice.due_date} 到期` : '未设置到期日' }}</div>
      </section>
      <div v-if="invoice" class="invoice-overview">
        <section>
          <h3>发票信息</h3>
          <el-descriptions :column="2">
            <el-descriptions-item label="未税金额">¥{{ formatCurrency(invoice.amount) }}</el-descriptions-item>
            <el-descriptions-item label="税率">{{ invoice.tax_rate }}%</el-descriptions-item>
            <el-descriptions-item label="税额">¥{{ formatCurrency(invoice.tax_amount) }}</el-descriptions-item>
            <el-descriptions-item label="到期日期">{{ invoice.due_date || '—' }}</el-descriptions-item>
            <el-descriptions-item label="发票描述" :span="2">{{ invoice.description || '—' }}</el-descriptions-item>
            <el-descriptions-item label="备注" :span="2">{{ invoice.notes || '—' }}</el-descriptions-item>
            <template v-if="isVoided">
          <el-descriptions-item label="作废原因" :span="2">{{
            invoice.void_reason || "-"
          }}</el-descriptions-item>
          <el-descriptions-item label="作废操作人">{{
            invoice.voided_by || "-"
          }}</el-descriptions-item>
          <el-descriptions-item label="作废时间">{{
            invoice.voided_at ? formatDate(invoice.voided_at) : "-"
          }}</el-descriptions-item>
        </template>
        <el-descriptions-item label="创建时间" :span="2">{{ formatDate(invoice.created_at) }}</el-descriptions-item>
          </el-descriptions>
        </section>
        <section>
          <h3>开票计划分摊</h3>
          <div v-for="item in invoice.plan_allocations" :key="item.plan_id" class="allocation">
            <span>{{ planNames.get(item.plan_id) || '开票计划名称不可用' }}</span>
            <strong>¥{{ formatCurrency(Number(item.allocated_amount)) }}</strong>
          </div>
          <p v-if="!invoice.plan_allocations?.length">暂无分摊记录</p>
        </section>
      </div>
      <el-tabs v-if="invoice" class="records">
        <el-tab-pane :label="`收款记录 ${invoice.payments?.length || 0}`">
          <!-- 支付记录表格 -->
        <div v-if="invoice.payments && invoice.payments.length > 0">
          <el-table :data="invoice.payments" style="width: 100%">
            <el-table-column label="收款编号" width="130">
              <template #default="{ row }">
                <el-link type="primary" @click="viewPayment(row.id)">PAY-{{ row.id }}</el-link>
              </template>
            </el-table-column>
            <el-table-column prop="amount" label="分配至本票" width="130">
              <template #default="{ row }">
                ¥{{ formatCurrency(row.amount) }}
              </template>
            </el-table-column>
            <el-table-column prop="payment_date" label="到账日期" width="120">
              <template #default="{ row }">
                {{ formatDate(row.payment_date) }}
              </template>
            </el-table-column>
            <el-table-column prop="payment_method" label="收款方式" width="120">
              <template #default="{ row }">
                {{ getPaymentMethodText(row.payment_method) }}
              </template>
            </el-table-column>
            <el-table-column
              prop="reference_number"
              label="参考号"
              width="150"
            />
            <el-table-column prop="status" label="状态" width="100">
              <template #default="{ row }">
                <el-tag :type="getPaymentStatusType(row.status)">
                  {{ getPaymentStatusText(row.status) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="核对状态" min-width="125">
              <template #default="{ row }">{{ checkLabel(row) }}</template>
            </el-table-column>
            <el-table-column prop="notes" label="备注" />
            <el-table-column label="操作" width="124" fixed="right">
              <template #default="{ row }">
                <el-button link @click="viewPayment(row.id)"
                  >查看</el-button
                >
                <el-button
                  v-if="!isVoided"
                  link
                  type="primary"
                  @click="editPayment(row.id)"
                  >编辑</el-button
                >
              </template>
            </el-table-column>
          </el-table>
        </div>

        <!-- 无支付记录时的提示 -->
        <div v-else class="text-center py-8 text-gray-500">
          <p>该发票暂无关联收款</p>
        </div>

      </el-tab-pane>
        <el-tab-pane :label="`发票附件 ${attachments.length}`">
          <!-- 文件上传（已作废时隐藏） -->
        <div v-if="!isVoided" class="mb-4">
          <FileUpload
            :upload-url="`/invoices/${invoiceId}/attachments`"
            @success="handleAttachmentUpload"
            @error="handleUploadError"
          />
        </div>

        <!-- 附件列表（已作废时只读） -->
        <AttachmentList
          :attachments="attachments"
          :loading="attachmentsLoading"
          attachment-type="invoice"
          :read-only="isVoided"
          @delete="handleDeleteAttachment"
          @refresh="fetchAttachments"
        />
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- 坏账信息卡片 -->
    <div v-if="hasBadDebt" class="mt-6">
      <el-card>
        <template #header>
          <div class="flex items-center">
            <span class="font-semibold text-red-600">坏账信息</span>
          </div>
        </template>
        <el-descriptions :column="2" border>
          <el-descriptions-item label="坏账金额">
            <span class="text-red-600 font-semibold"
              >¥{{ formatCurrency(badDebtAmount) }}</span
            >
          </el-descriptions-item>
          <el-descriptions-item label="坏账原因">{{
            badDebtReason || "-"
          }}</el-descriptions-item>
          <el-descriptions-item label="标记时间">{{
            badDebtMarkedAt || "-"
          }}</el-descriptions-item>
        </el-descriptions>
      </el-card>
    </div>

    <!-- 标记坏账对话框 -->
    <el-dialog
      v-model="showBadDebtDialog"
      title="标记坏账"
      width="min(500px, 94vw)"
      :close-on-click-modal="false"
    >
      <el-form :model="badDebtForm" label-width="120px">
        <el-form-item label="坏账金额" required>
          <el-input-number
            v-model="badDebtForm.bad_debt_amount"
            :min="0.01"
            :max="unpaidAmount"
            :precision="2"
            :step="100"
            style="width: 100%"
          />
          <div class="form-tip">
            未收金额：¥{{ formatCurrency(unpaidAmount) }}
          </div>
        </el-form-item>
        <el-form-item label="坏账原因" required>
          <el-input
            v-model="badDebtForm.bad_debt_reason"
            type="textarea"
            :rows="4"
            placeholder="请输入坏账原因"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showBadDebtDialog = false">取消</el-button>
        <el-button
          type="danger"
          :loading="badDebtLoading"
          @click="handleMarkBadDebt"
        >
          确认标记
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, computed, watch } from "vue";
import { useRouter, useRoute } from "vue-router";
import { type TagProps, ElMessage, ElMessageBox } from "element-plus";
import { invoiceApi } from "@/api";
import { attachmentApi } from "@/api/attachment";
import { badDebtApi } from "@/api/badDebt";
import { useKitStore } from "@/stores/kit";
import type { Invoice, Payment } from "@/api/types";
import { contractLabel, customerName, matchesRecord } from "@/views/contracts/labels";
import LinkPayment from "@/views/payments/LinkPayment.vue";
import { checks, cents } from "@/views/payments/receipt";
const checkLabel = (payment: Payment) => checks[payment.check_status];
import type { Attachment } from "@/api/attachment";
import FileUpload from "@/components/FileUpload.vue";
import AttachmentList from "@/components/AttachmentList.vue";

const router = useRouter();
const route = useRoute();
const kitStore = useKitStore();

// 状态
const loading = ref(false);
const invoice = ref<Invoice>();
const linkedContract = computed(() => {
  const bill = invoice.value;
  if (bill && matchesRecord(bill.contract, bill.contract_id, kitStore.currentKitId)) return bill.contract;
});
const planNames = computed(() => {
  const names = new Map<number, string>();
  const contract = linkedContract.value;
  for (const plan of contract?.invoice_plans || []) {
    if (plan.contract_id === contract?.id && (plan.kit_id == null || plan.kit_id === kitStore.currentKitId)) {
      names.set(plan.id, plan.phase_name?.trim());
    }
  }
  return names;
});
const attachments = ref<Attachment[]>([]);
const attachmentsLoading = ref(false);

// 坏账相关状态
const showBadDebtDialog = ref(false);
const badDebtLoading = ref(false);
const badDebtForm = ref({ bad_debt_amount: 0, bad_debt_reason: "" });

const invoiceId = computed(() => Number(route.params.id));
const canMarkBadDebt = computed(
  () => !!invoice.value && ["sent", "overdue"].includes(invoice.value.status)
);
const badDebtAmount = computed(() =>
  Number(invoice.value?.bad_debt_amount || 0)
);
const hasBadDebt = computed(() => badDebtAmount.value > 0);
const badDebtReason = computed(() => invoice.value?.bad_debt_reason || "-");
const badDebtMarkedAt = computed(() =>
  invoice.value?.bad_debt_marked_at
    ? new Date(invoice.value.bad_debt_marked_at).toLocaleString("zh-CN")
    : "-"
);

// 是否已作废（后端终态：status === 'cancelled'）
const isVoided = computed(() => {
  return invoice.value?.status === "cancelled";
});

// 是否可以作废（只检查 pending/completed 支付，failed 不阻止）
const canVoidInvoice = computed(() => {
  if (!invoice.value) return false;
  if (!kitStore.currentKitId) return false;
  if (["cancelled", "paid", "bad_debt"].includes(invoice.value.status))
    return false;
  if (
    invoice.value.bad_debt_amount &&
    Number(invoice.value.bad_debt_amount) > 0
  )
    return false;
  // 只检查 pending/completed 支付记录
  const activePayments =
    invoice.value.payments?.filter((p) =>
      ["pending", "completed"].includes(p.status || "")
    ) || [];
  if (activePayments.length > 0) return false;
  return true;
});
// 作废按钮禁用原因
const voidDisabledReason = computed(() => {
  if (!invoice.value) return "";
  if (!kitStore.currentKitId) return "请切换到对应套账后操作";
  if (invoice.value.status === "cancelled") return "发票已作废";
  if (invoice.value.status === "paid") return "发票已支付";
  if (invoice.value.status === "bad_debt") return "发票已标记坏账";
  if (
    invoice.value.bad_debt_amount &&
    Number(invoice.value.bad_debt_amount) > 0
  )
    return "存在坏账金额";
  // 只检查 pending/completed 支付记录
  const activePayments =
    invoice.value.payments?.filter((p) =>
      ["pending", "completed"].includes(p.status || "")
    ) || [];
  if (activePayments.length > 0) return "存在收款记录";
  return "";
});

// 处理作废发票
const voidLoading = ref(false);

const handleVoidInvoice = async () => {
  if (!canVoidInvoice.value || voidLoading.value) return;
  voidLoading.value = true;

  try {
    const { value: reason } = await ElMessageBox.prompt(
      "请输入作废原因（此操作仅作废台账记录，不影响税务发票）",
      "作废发票",
      {
        confirmButtonText: "确认作废",
        cancelButtonText: "取消",
        inputValidator: (val) => {
          const trimmed = (val || "").trim();
          if (!trimmed) return "原因不能为空";
          if (trimmed.length > 500) return "原因不能超过500字符";
          return true;
        },
        inputPlaceholder: "请输入作废原因",
        type: "warning",
      }
    );

    const response = await invoiceApi.voidInvoice(
      invoiceId.value,
      reason.trim()
    );
    if (response.success) {
      ElMessage.success("发票已作废");
      await fetchInvoice();
    } else {
      ElMessage.error(response.message || "作废失败");
    }
  } catch (error) {
    if (error !== "cancel" && error !== "close") {
      console.error("Failed to void invoice:", error);
      ElMessage.error("作废失败");
    }
  } finally {
    voidLoading.value = false;
  }
};

// 未收款金额（已作废时为 0）
const overpaidAmount = computed(() => invoice.value && !isVoided.value
  ? Math.max(0, Math.round((getPaidAmount() - Number(invoice.value.total_amount)) * 100) / 100)
  : 0);
const unpaidAmount = computed(() => {
  if (!invoice.value) return 0;
  if (isVoided.value) return 0;
  if (invoice.value.status === 'draft') return 0;
  return Math.max(0, Math.round((Number(invoice.value.total_amount) - Number(invoice.value.bad_debt_amount || 0) - getPaidAmount()) * 100) / 100);
});

// 格式化货币
const formatCurrency = (amount: number) => {
  return new Intl.NumberFormat("zh-CN").format(amount);
};

// 格式化日期
const formatDate = (dateString: string) => {
  return new Date(dateString).toLocaleString("zh-CN");
};

// 获取状态类型
const getStatusType = (status: string) => {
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

// 获取状态文本
const getStatusText = (status: string) => {
  const statusMap: Record<string, string> = {
    draft: "草稿",
    sent: "已开票",
    paid: "已支付",
    overdue: "逾期",
    cancelled: "已作废",
    bad_debt: "坏账",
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

// 获取支付状态类型
const getPaymentStatusType = (status: string) => {
  const statusMap: Record<string, TagProps["type"]> = {
    pending: "warning",
    completed: "success",
    failed: "danger",
  };
  return statusMap[status] || "info";
};

// 获取支付状态文本
const getPaymentStatusText = (status: string) => {
  const statusMap: Record<string, string> = {
    pending: "待处理",
    completed: "已完成",
    failed: "失败",
  };
  return statusMap[status] || status;
};

// 计算已收款金额
const getPaidAmount = () => {
  if (!invoice.value?.payments || !Array.isArray(invoice.value.payments)) {
    return 0;
  }
  return invoice.value.payments
    .filter((payment) => payment.status === "completed")
    .reduce((sum, payment) => sum + cents(payment.amount), 0) / 100;
};

// 获取发票详情
const fetchInvoice = async () => {
  try {
    loading.value = true;
    const kitId = kitStore.currentKitId;
    const id = invoiceId.value;
    if (!kitId) return;
    const response = await invoiceApi.getInvoiceById(id);

    if (response.success && response.data && kitId === kitStore.currentKitId && id === invoiceId.value) {
      if (matchesRecord(response.data, id, kitId)) invoice.value = response.data;
    }
  } catch (error) {
    console.error("Failed to fetch invoice:", error);
    ElMessage.error("获取发票信息失败");
  } finally {
    loading.value = false;
  }
};

// 编辑发票
const editInvoice = () => {
  router.push(`/invoices/${invoiceId.value}/edit`);
};

// 查看支付详情
const viewPayment = (paymentId: number) => {
  router.push(`/payments/${paymentId}`);
};

// 编辑支付记录
const editPayment = (paymentId: number) => {
  router.push(`/payments/${paymentId}/edit`);
};

// 创建支付记录
const createPayment = () => {
  router.push({ path: "/payments/create", query: { contractId: invoice.value?.contract_id, invoiceId: invoiceId.value } });
};

// 标记坏账
const handleMarkBadDebt = async () => {
  if (badDebtForm.value.bad_debt_amount <= 0) {
    ElMessage.warning("坏账金额必须大于 0");
    return;
  }
  if (!badDebtForm.value.bad_debt_reason) {
    ElMessage.warning("请填写坏账原因");
    return;
  }

  try {
    badDebtLoading.value = true;
    const response = await badDebtApi.markAsBadDebt({
      invoice_id: invoiceId.value,
      bad_debt_amount: badDebtForm.value.bad_debt_amount,
      bad_debt_reason: badDebtForm.value.bad_debt_reason,
    });
    if (response.success) {
      ElMessage.success("已标记为坏账");
      showBadDebtDialog.value = false;
      badDebtForm.value = { bad_debt_amount: 0, bad_debt_reason: "" };
      await fetchInvoice();
    } else {
      ElMessage.error(response.message || "标记坏账失败");
    }
  } catch (error: any) {
    ElMessage.error(error.message || "标记坏账失败");
  } finally {
    badDebtLoading.value = false;
  }
};

// 撤销坏账
const handleUndoBadDebt = async () => {
  try {
    await ElMessageBox.confirm(
      "确认撤销该发票的坏账标记？撤销后发票状态将恢复为逾期。",
      "确认撤销",
      {
        confirmButtonText: "确认",
        cancelButtonText: "取消",
        type: "warning",
      }
    );
  } catch {
    return;
  }

  try {
    const response = await badDebtApi.undoBadDebt(invoiceId.value);
    if (response.success) {
      ElMessage.success("已撤销坏账");
      await fetchInvoice();
    } else {
      ElMessage.error(response.message || "撤销坏账失败");
    }
  } catch (error: any) {
    ElMessage.error(error.message || "撤销坏账失败");
  }
};

// 返回上一页
const goBack = () => {
  router.go(-1);
};

// 获取附件列表
const fetchAttachments = async () => {
  try {
    attachmentsLoading.value = true;
    const response = await attachmentApi.getInvoiceAttachments(invoiceId.value);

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
    const response = await attachmentApi.deleteInvoiceAttachment(
      invoiceId.value,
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
  fetchInvoice();
  fetchAttachments();
});
watch(() => kitStore.currentKitId, (id) => {
  invoice.value = undefined;
  attachments.value = [];
  showBadDebtDialog.value = false;
  if (!id) return;
  fetchInvoice();
  fetchAttachments();
});
</script>

<style scoped>
.identity { min-width: 0; flex: 1 1 300px; overflow-wrap: anywhere; }
.page-header, .actions, .allocation { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.actions :deep(.el-button + .el-button) { margin-left: 0; }
.invoice-body, .invoice-overview, .summary { display: grid; gap: 18px; grid-template-columns: minmax(0, 1fr); }
.invoice-overview { grid-template-columns: minmax(0, 2fr) minmax(285px, 1fr); }
.invoice-body section, .records { border: 1px solid var(--color-border-base); border-radius: 14px; background: var(--color-bg-container); min-width: 0; overflow-wrap: anywhere; padding: 20px 24px; }
.invoice-body .summary { padding: 0; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0; color: var(--color-text-secondary); font-size: 13px; }
.summary div { padding: 19px 24px; }
.summary div + div { border-left: 1px solid var(--color-border-base); }
.summary strong { display: block; margin: 5px 0; font-size: 24px; color: var(--color-text-primary); }
.summary .paid { color: var(--el-color-success); }
.allocation { justify-content: space-between; padding: 12px 0; border-top: 1px solid var(--color-border-lighter); }
.records { padding-top: 6px; }
h3 { font-size: 16px; margin: 0 0 18px; }
p { margin: 6px 0 0; color: var(--color-text-secondary); }
:deep(.el-descriptions__table) { table-layout: fixed; }
:deep(.el-descriptions__label) { color: var(--color-text-secondary); }
:deep(.cell) { white-space: normal; overflow-wrap: anywhere; }
@media (max-width: 900px) {
  .invoice-overview, .invoice-body .summary { grid-template-columns: minmax(0, 1fr); }
  .summary div + div { border-left: none; border-top: 1px solid var(--color-border-base); }
}
.text-gray-500 {
  color: #9ca3af;
}

.mt-4 {
  margin-top: 1rem;
}

.mt-6 {
  margin-top: 1.5rem;
}

.mb-4 {
  margin-bottom: 1rem;
}

.text-lg {
  font-size: 1.125rem;
}

.font-semibold {
  font-weight: 600;
}

.text-center {
  text-align: center;
}

.py-8 {
  padding-top: 2rem;
  padding-bottom: 2rem;
}
</style>
