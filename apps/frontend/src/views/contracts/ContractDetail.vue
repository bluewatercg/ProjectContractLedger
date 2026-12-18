<template>
  <div class="page-container">
    <div class="page-header">
      <h2 class="page-title">合同详情</h2>
      <div>
        <el-button @click="goBack">返回</el-button>
        <el-button type="primary" @click="editContract">编辑</el-button>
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

    <div v-loading="loading">
      <el-alert
        v-if="contract?.lifecycle_status === 'conflict'"
        title="合同已标记完成，但结束日期尚未到。请核对合同期限和实际完成情况。"
        type="warning"
        :closable="false"
      />
      <el-descriptions v-if="contract" :column="2" border>
        <el-descriptions-item label="合同编号">{{
          contract.contract_number
        }}</el-descriptions-item>
        <el-descriptions-item label="合同标题">{{
          contract.title
        }}</el-descriptions-item>
        <el-descriptions-item label="项目负责人" :span="2">{{
          contract.project_owner || "未填写"
        }}</el-descriptions-item>
        <el-descriptions-item label="客户名称">{{
          contract.customer?.name || "-"
        }}</el-descriptions-item>
        <el-descriptions-item label="业务分类">{{
          contract.businessCategory?.name || "-"
        }}</el-descriptions-item>
        <el-descriptions-item label="合同金额"
          >¥{{ formatCurrency(contract.total_amount) }}</el-descriptions-item
        >
        <el-descriptions-item label="开始日期">{{
          contract.start_date
        }}</el-descriptions-item>
        <el-descriptions-item label="结束日期">{{
          contract.end_date
        }}</el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag :type="getStatusType(contract.lifecycle_status || contract.status)">
            {{ getStatusText(contract.lifecycle_status || contract.status) }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="创建时间">{{
          formatDate(contract.created_at)
        }}</el-descriptions-item>
        <el-descriptions-item label="合同描述" :span="2">{{
          contract.description || "-"
        }}</el-descriptions-item>
        <el-descriptions-item label="合同条款" :span="2">
          <div style="white-space: pre-wrap">{{ contract.terms || "-" }}</div>
        </el-descriptions-item>
        <el-descriptions-item label="备注" :span="2">{{
          contract.notes || "-"
        }}</el-descriptions-item>
      </el-descriptions>

      <ContractRelationPanel
        v-if="contract"
        :timeline="contract.contractTimeline"
        @view="viewRelatedContract"
      />

      <!-- 发票和收款信息 -->
      <div v-if="contract" id="payments" ref="paymentsSection" class="mt-6">
        <el-tabs v-model="activeTab">
          <el-tab-pane label="发票与收款" name="invoices">
            <div class="receipt-actions">
              <h3 class="text-lg font-semibold">关联发票及收款情况</h3>
              <LinkPayment :contract-id="contract.id" />
              <el-button type="primary" @click="goToCreatePayment()">登记新收款</el-button>
            </div>

              <!-- 汇总统计 -->
              <div class="stats-container">
                <div class="stat-card stat-card-blue">
                  <div class="stat-label">正式发票数</div>
                  <div class="stat-value">{{ contract.invoiceCount ?? 0 }}</div>
                </div>
                <div class="stat-card stat-card-green">
                  <div class="stat-label">已开票总额</div>
                  <div class="stat-value">
                    ¥{{ formatCurrency(contract.invoicedAmount ?? 0) }}
                  </div>
                </div>
                <div class="stat-card stat-card-purple">
                  <div class="stat-label">未开票总额</div>
                  <div class="stat-value">
                    ¥{{ formatCurrency(contract.uninvoicedAmount ?? 0) }}
                  </div>
                  <div
                    v-if="(contract.uninvoicedAmount ?? 0) > 0"
                    class="stat-action"
                  >
                    <el-button
                      type="primary"
                      size="small"
                      @click="goToCreateInvoice"
                      class="action-button"
                    >
                      开票
                    </el-button>
                  </div>
                </div>
                <div class="stat-card stat-card-orange">
                  <div class="stat-label">合同已收（含未开票）</div>
                  <div class="stat-value">
                    ¥{{ formatCurrency(contract.paidAmount ?? 0) }}
                  </div>
                  <el-link type="primary" @click="router.push(`/payments?contractId=${contract.id}`)">查看分配流水</el-link>
                </div>
                <div class="stat-card">
                  <div class="stat-label">其中已关联发票</div>
                  <div class="stat-value">¥{{ formatCurrency(contract.invoicePaidAmount ?? 0) }}</div>
                </div>
                <div class="stat-card stat-card-red">
                  <div class="stat-label">发票待收</div>
                  <div class="stat-value">
                    ¥{{ formatCurrency(contract.unpaidAmount ?? 0) }}
                  <div v-if="contract.overpaidAmount" class="text-sm">超收 ¥{{ formatCurrency(contract.overpaidAmount) }}</div>
                  </div>
                </div>
              </div>

              <!-- 发票列表 -->
              <el-table v-if="contract.invoices?.length"
                :data="contract?.invoices || []"
                border
                style="width: 100%"
              >
                <el-table-column
                  prop="invoice_number"
                  label="发票编号"
                  width="150"
                >
                  <template #default="scope">
                    <el-link
                      type="primary"
                      @click="goToViewInvoice(scope.row.id)"
                      :underline="false"
                      class="invoice-link"
                    >
                      {{ scope.row.invoice_number }}
                    </el-link>
                  </template>
                </el-table-column>
                <el-table-column prop="amount" label="发票金额" width="120">
                  <template #default="scope">
                    ¥{{ formatCurrency(scope.row.total_amount) }}
                  </template>
                </el-table-column>
                <el-table-column prop="issue_date" label="开票日期" width="120">
                  <template #default="scope">
                    {{ formatDate(scope.row.issue_date) }}
                  </template>
                </el-table-column>
                <el-table-column prop="status" label="发票状态" width="100">
                  <template #default="scope">
                    <el-tag :type="getInvoiceStatusType(scope.row.status)">
                      {{ getInvoiceStatusText(scope.row.status) }}
                    </el-tag>
                  </template>
                </el-table-column>
                <el-table-column label="收款情况" min-width="300">
                  <template #default="scope">
                    <div>
                      <!-- 收款记录列表 -->
                      <div
                        v-if="
                          scope.row.payments && scope.row.payments.length > 0
                        "
                      >
                        <div
                          v-for="payment in scope.row.payments"
                          :key="payment.id"
                          class="payment-item"
                        >
                          <div class="payment-header">
                            <el-link type="primary" @click="router.push(`/payments/${payment.id}`)">PAY-{{ payment.id }}</el-link>
                            <div class="payment-amount">
                              <span class="amount-text"
                                >¥{{ formatCurrency(payment.amount) }}</span
                              >
                              <span class="date-text">{{
                                formatDate(payment.payment_date)
                              }}</span>
                            </div>
                            <div class="payment-tags">
                              <el-tag
                                size="small"
                                :type="getPaymentStatusType(payment.status)"
                              >
                                {{ getPaymentStatusText(payment.status) }}
                              </el-tag>
                              <el-tag size="small" type="info">
                                {{
                                  getPaymentMethodText(payment.payment_method)
                                }}
                              </el-tag>
                            </div>
                          </div>
                          <div
                            v-if="payment.reference_number"
                            class="reference-number"
                          >
                            参考号: {{ payment.reference_number }}
                          </div>
                        </div>
                      </div>
                      <div v-else class="text-gray-500 text-sm mb-2">
                        暂无收款记录
                      </div>

                      <!-- 收款汇总和操作按钮 -->
                      <div
                        v-if="balances.has(scope.row.id)"
                        class="payment-summary"
                      >
                        已收 ¥{{ formatCurrency(balances.get(scope.row.id)?.paidAmount ?? 0) }} /
                        待收 ¥{{ formatCurrency(balances.get(scope.row.id)?.unpaidAmount ?? 0) }}
                        <span v-if="balances.get(scope.row.id)?.overpaidAmount">
                          / 超收 ¥{{ formatCurrency(balances.get(scope.row.id)?.overpaidAmount ?? 0) }}
                        </span>
                        <el-button
                          v-if="balances.get(scope.row.id)?.unpaidAmount"
                          type="primary"
                          size="small"
                          @click="goToCreatePayment(scope.row.id)"
                          class="ml-2"
                        >
                          登记新收款
                        </el-button>
                      </div>
                    </div>
                  </template>
                </el-table-column>
              </el-table>
            <div v-else class="mt-6">
              <div class="text-center py-8 text-gray-500">
                <p>该合同暂无关联发票</p>
                <el-button
                  type="primary"
                  @click="goToCreateInvoice"
                  class="mt-4"
                >
                  立即开票
                </el-button>
              </div>
            </div>
          </el-tab-pane>

          <el-tab-pane label="收款计划" name="paymentPlans" lazy>
            <ContractPaymentPlanPanel :key="contract.id" :contract-id="contract.id" />
          </el-tab-pane>
          <el-tab-pane label="开票计划" name="plans">
            <ContractInvoicePlanPanel
              :contract-id="contractId"
              :contract-amount="safeNumber(contract.total_amount)"
              :plans="contract.invoice_plans || []"
              @updated="handlePlansUpdated"
            />
          </el-tab-pane>
        </el-tabs>
      </div>

      <!-- 合同附件 -->
      <div v-if="contract" class="mt-6">
        <h3 class="text-lg font-semibold mb-4">合同附件</h3>

        <!-- 文件上传 -->
        <div class="mb-4">
          <FileUpload
            :upload-url="`/contracts/${contractId}/attachments`"
            @success="handleAttachmentUpload"
            @error="handleUploadError"
          />
        </div>

        <!-- 附件列表 -->
        <AttachmentList
          :attachments="attachments"
          :loading="attachmentsLoading"
          attachment-type="contract"
          @delete="handleDeleteAttachment"
          @refresh="fetchAttachments"
        />
      </div>
    </div>

    <!-- 确认不续签对话框 -->
    <el-dialog
      v-model="showNonRenewDialog"
      title="确认不续签"
      width="500px"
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
const activeTab = ref<"invoices" | "plans" | "paymentPlans">("invoices");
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
      contract.value = response.data;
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
.receipt-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px; }
.receipt-actions h3 { margin: 0 auto 0 0; }
/* 页面标题区域 */
.page-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 24px;
  flex-wrap: wrap;
  gap: 12px;
}

.page-title {
  font-size: 24px;
  font-weight: 600;
  color: var(--color-text-primary);
  margin: 0;
  line-height: 1.3;
}

.page-header > div {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

/* 统计卡片容器 */
.stats-container {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 16px;
  margin-bottom: 24px;
}

.stat-card {
  padding: 16px 20px;
  border-radius: var(--radius-lg);
  background: var(--color-bg-container);
  border: 1px solid var(--color-border-base);
  box-shadow: var(--shadow-sm);
  transition: border-color 0.2s ease;
}

.stat-card:hover {
  border-color: var(--color-primary-light);
}

.stat-label {
  font-size: 13px;
  color: var(--color-text-muted);
  margin-bottom: 8px;
  font-weight: 500;
}

.stat-value {
  font-size: 24px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--color-text-primary);
  word-break: break-all;
}

.stat-action {
  margin-top: 12px;
}

.action-button {
  width: 100%;
}

/* 收款记录样式 */
.payment-item {
  margin-bottom: 8px;
  padding: 12px;
  background-color: var(--color-bg-secondary);
  border-radius: var(--radius-base);
  border: 1px solid var(--color-border-base);
}

.payment-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.payment-amount {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.amount-text {
  font-weight: 600;
  font-size: 16px;
  color: var(--color-text-primary);
  word-break: break-all;
}

.date-text {
  font-size: 12px;
  color: var(--color-text-muted);
  margin-top: 2px;
}

.payment-tags {
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
}

.reference-number {
  font-size: 12px;
  color: var(--color-text-muted);
  margin-top: 8px;
}

.payment-summary {
  font-size: 14px;
  color: var(--color-text-regular);
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--color-border-base);
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.payment-summary .ml-2 {
  margin-left: 0;
}

/* 发票编号链接样式 */
.invoice-link {
  font-weight: 500;
  cursor: pointer;
  color: var(--color-primary);
  text-decoration: none;
  transition: color 0.2s ease;
}

.invoice-link:hover {
  color: var(--color-primary-dark);
  text-decoration: underline;
}

/* 描述列表圆角 */
:deep(.el-descriptions) {
  border-radius: var(--radius-lg);
  overflow: hidden;
}

/* 响应式 */
@media (max-width: 768px) {
  .stats-container {
    grid-template-columns: 1fr;
  }

  .page-header {
    flex-direction: column;
    align-items: flex-start;
  }

  .page-header > div {
    width: 100%;
  }

  .page-header > div .el-button {
    flex: 1;
  }

  .stat-value {
    font-size: 20px;
  }

  .payment-header {
    flex-direction: column;
    align-items: flex-start;
  }
}

/* 辅助类 */
.mt-6 {
  margin-top: 24px;
}

.mb-4 {
  margin-bottom: 16px;
}

.text-lg {
  font-size: 18px;
}

.font-semibold {
  font-weight: 600;
}

.text-center {
  text-align: center;
}

.py-8 {
  padding: 32px 0;
}

.text-gray-500 {
  color: var(--color-text-muted);
}

.text-sm {
  font-size: 14px;
}
</style>
