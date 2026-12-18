<template>
  <div class="page-container">
    <div class="page-header">
      <h2 class="page-title">发票详情</h2>
      <div>
        <el-button @click="goBack">返回</el-button>
        <el-button v-if="!isVoided" type="primary" @click="editInvoice"
          >编辑</el-button
        >
        <el-button
          v-if="!isVoided && canMarkBadDebt"
          type="danger"
          @click="showBadDebtDialog = true"
        >
          标记坏账
        </el-button>
        <el-button
          v-if="!isVoided && hasBadDebt"
          type="warning"
          @click="handleUndoBadDebt"
        >
          撤销坏账
        </el-button>
        <el-button
          v-if="!isVoided"
          type="warning"
          :disabled="!canVoidInvoice || voidLoading"
          :loading="voidLoading"
          :title="!canVoidInvoice ? voidDisabledReason : ''"
          @click="handleVoidInvoice"
        >
          作废
        </el-button>
      </div>
    </div>

    <div v-loading="loading">
      <!-- 发票基本信息 -->
      <el-descriptions v-if="invoice" :column="2" border>
        <el-descriptions-item label="发票编号">{{
          invoice.invoice_number
        }}</el-descriptions-item>
        <el-descriptions-item label="合同标题">{{
          invoice.contract?.title || "-"
        }}</el-descriptions-item>
        <el-descriptions-item label="客户名称">{{
          invoice.contract?.customer?.name || "-"
        }}</el-descriptions-item>
        <el-descriptions-item label="发票金额"
          >¥{{ formatCurrency(invoice.amount) }}</el-descriptions-item
        >
        <el-descriptions-item label="税率"
          >{{ invoice.tax_rate }}%</el-descriptions-item
        >
        <el-descriptions-item label="税额"
          >¥{{ formatCurrency(invoice.tax_amount) }}</el-descriptions-item
        >
        <el-descriptions-item label="总金额"
          >¥{{ formatCurrency(invoice.total_amount) }}</el-descriptions-item
        >
        <el-descriptions-item label="开票日期">{{
          invoice.issue_date
        }}</el-descriptions-item>
        <el-descriptions-item label="发票描述" :span="2">{{
          invoice.description || "-"
        }}</el-descriptions-item>
        <el-descriptions-item label="备注" :span="2">{{
          invoice.notes || "-"
        }}</el-descriptions-item>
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
        <el-descriptions-item label="到期日期">{{
          invoice.due_date || "-"
        }}</el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag :type="getStatusType(invoice.status)">
            {{ getStatusText(invoice.status) }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="创建时间">{{
          formatDate(invoice.created_at)
        }}</el-descriptions-item>
      </el-descriptions>

      <div v-if="invoice" class="mt-6">
        <div class="flex items-center justify-between mb-4">
          <h3 class="text-lg font-semibold">发票收款情况</h3>
          <div v-if="!isVoided && invoice.status !== 'draft'">
            <LinkPayment :contract-id="invoice.contract_id" :invoice-id="invoice.id" />
            <el-button type="primary" @click="createPayment">登记新收款</el-button>
          </div>
        </div>

        <!-- 支付统计 -->
        <div class="payment-summary mb-4">
          <el-row :gutter="20">
            <el-col :span="8">
              <el-card class="summary-card">
                <div class="summary-item">
                  <div class="summary-label">发票总额</div>
                  <div class="summary-value total">
                    ¥{{ formatCurrency(invoice.total_amount) }}
                  </div>
                </div>
              </el-card>
            </el-col>
            <el-col :span="8">
              <el-card class="summary-card">
                <div class="summary-item">
                  <div class="summary-label">本票已收</div>
                  <div class="summary-value paid">
                    ¥{{ formatCurrency(getPaidAmount()) }}
                  </div>
                </div>
              </el-card>
            </el-col>
            <el-col :span="8">
              <el-card class="summary-card">
                <div class="summary-item">
                  <div class="summary-label">{{ overpaidAmount ? "超收款" : "发票待收" }}</div>
                  <div class="summary-value unpaid">
                    ¥{{ formatCurrency(overpaidAmount || unpaidAmount) }}
                  </div>
                </div>
              </el-card>
            </el-col>
          </el-row>
        </div>

        <!-- 支付记录表格 -->
        <div v-if="invoice.payments && invoice.payments.length > 0">
          <el-table :data="invoice.payments" border style="width: 100%">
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
            <el-table-column label="操作" width="150">
              <template #default="{ row }">
                <el-button size="small" @click="viewPayment(row.id)"
                  >查看</el-button
                >
                <el-button
                  v-if="!isVoided"
                  size="small"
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
      </div>

      <!-- 发票附件 -->
      <div v-if="invoice" class="mt-6">
        <h3 class="text-lg font-semibold mb-4">发票附件</h3>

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
      </div>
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
      width="500px"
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
      invoice.value = response.data;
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
.payment-summary {
  margin-bottom: 20px;
}

.summary-card {
  text-align: center;
  border-radius: 8px;
}

.summary-item {
  padding: 10px;
}

.summary-label {
  font-size: 14px;
  color: #666;
  margin-bottom: 8px;
}

.summary-value {
  font-size: 24px;
  font-weight: bold;
  margin: 0;
}

.summary-value.total {
  color: #409eff;
}

.summary-value.paid {
  color: #67c23a;
}

.summary-value.unpaid {
  color: #f56c6c;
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
