<template>
  <div class="page-container">
    <div class="invoice-form-container">
      <!-- 表单头部 -->
      <div class="form-header">
        <h2 class="form-title">{{ isEdit ? "编辑发票" : "新建发票" }}</h2>
        <p class="form-description">
          {{
            isEdit
              ? "修改发票信息，确保所有必填项准确无误"
              : "创建新的发票记录，填写完整的发票信息"
          }}
        </p>
      </div>

      <el-form
        ref="formRef"
        :model="form"
        :rules="rules"
        label-width="120px"
        v-loading="loading"
      >
        <!-- 基本信息 -->
        <div class="form-section">
          <h3 class="section-title">
            <el-icon><Document /></el-icon>
            基本信息
          </h3>
          <div class="form-grid">
            <el-form-item
              label="客户"
              prop="customer_id"
              class="form-item-full"
            >
              <CustomerSelect
                v-model="selectedCustomerId"
                placeholder="请选择客户（支持搜索）"
                :only-with-active-contracts="true"
                @change="handleCustomerChange"
                v-if="!isEdit"
              />
              <span v-else>{{ linkedCustomer }}</span>
            </el-form-item>

            <el-form-item
              label="合同"
              prop="contract_id"
              class="form-item-full"
            >
              <ContractSelect
                v-model="form.contract_id"
                :customer-id="selectedCustomerId ?? undefined"
                placeholder="请选择合同（支持搜索）"
                @change="handleContractChange"
                v-if="!isEdit"
              />
              <span v-else>{{ linkedContract }}</span>
            </el-form-item>
          </div>
        </div>

        <!-- 金额信息 -->
        <div class="form-section">
          <h3 class="section-title">
            <el-icon><Money /></el-icon>
            金额信息
          </h3>
          <div class="form-grid">
            <el-form-item label="发票金额" prop="amount">
              <el-input-number
                v-model="form.amount"
                :min="0"
                :precision="2"
                style="width: 100%"
                placeholder="请输入发票金额"
                @change="calculateTotal"
              />
            </el-form-item>

            <el-form-item label="税率(%)" prop="tax_rate">
              <el-input-number
                v-model="form.tax_rate"
                :min="0"
                :max="100"
                :precision="2"
                style="width: 100%"
                placeholder="请输入税率"
                @change="calculateTotal"
              />
            </el-form-item>

            <el-form-item label="税额">
              <el-input-number
                :model-value="taxAmount"
                disabled
                :precision="2"
                style="width: 100%"
              />
            </el-form-item>

            <el-form-item label="总金额">
              <el-input-number
                :model-value="totalAmount"
                disabled
                :precision="2"
                style="width: 100%"
              />
            </el-form-item>

            <el-form-item
              v-if="contractInvoicePlans.length > 0"
              label="开票计划分摊"
              class="form-item-full"
            >
              <div class="plan-allocation-box">
                <div class="plan-allocation-tip">
                  可部分分摊。未修改时保留原分摊；关闭全部期次并保存会清空分摊。
                </div>
                <el-table :data="planAllocationRows" border size="small">
                  <el-table-column label="期数" width="90">
                    <template #default="scope">
                      <el-switch
                        v-model="scope.row.enabled"
                        size="small"
                        @change="onPlanAllocationToggle(scope.row)"
                      />
                    </template>
                  </el-table-column>
                  <el-table-column label="期数名称" min-width="200">
                    <template #default="scope">
                      <span>{{ scope.row.phase_name }}</span>
                      <span class="plan-meta">
                        计划 ¥{{ formatPlanAmount(scope.row.planned_amount) }}，已开
                        ¥{{ formatPlanAmount(scope.row.allocated_this_plan || 0) }}
                      </span>
                    </template>
                  </el-table-column>
                  <el-table-column label="计入本期" width="170">
                    <template #default="scope">
                      <el-input-number
                        v-model="scope.row.allocated_amount"
                        :min="0"
                        :precision="2"
                        size="small"
                        :disabled="!scope.row.enabled"
                        style="width: 100%"
                        @change="onPlanAllocationAmountChange"
                      />
                    </template>
                  </el-table-column>
                </el-table>
                <div class="plan-allocation-summary">
                  已分摊：
                  <span :class="allocationExceedsInvoice ? 'text-danger' : 'text-primary'">
                    ¥{{ formatPlanAmount(allocationTotal) }}
                  </span>
                  / 发票总额 ¥{{ formatPlanAmount(totalAmount) }}，未分摊
                  ¥{{ formatPlanAmount(Math.max(0, totalAmount - allocationTotal)) }}
                </div>
              </div>
            </el-form-item>
          </div>
        </div>

        <!-- 日期信息 -->
        <div class="form-section">
          <h3 class="section-title">
            <el-icon><Calendar /></el-icon>
            日期信息
          </h3>
          <div class="form-grid">
            <el-form-item label="开票日期" prop="issue_date">
              <el-date-picker
                v-model="form.issue_date"
                type="date"
                placeholder="请选择开票日期"
                style="width: 100%"
              />
            </el-form-item>

            <el-form-item label="到期日期" prop="due_date">
              <el-date-picker
                v-model="form.due_date"
                type="date"
                placeholder="请选择到期日期"
                style="width: 100%"
              />
            </el-form-item>
          </div>
        </div>

        <!-- 描述与备注 -->
        <div class="form-section">
          <h3 class="section-title">
            <el-icon><Memo /></el-icon>
            描述与备注
          </h3>
          <div class="form-grid">
            <el-form-item
              label="发票描述"
              prop="description"
              class="form-item-full"
            >
              <el-input
                v-model="form.description"
                type="textarea"
                :rows="4"
                placeholder="请输入发票描述（发票号等）"
              />
            </el-form-item>

            <el-form-item label="备注" prop="notes" class="form-item-full">
              <el-input
                v-model="form.notes"
                type="textarea"
                :rows="4"
                placeholder="请输入备注信息"
              />
            </el-form-item>
          </div>
        </div>

        <div class="form-actions">
          <el-button @click="goBack">取消</el-button>
          <el-button
            type="primary"
            :loading="submitting"
            :disabled="loading || submitting || isVoided || !invoiceReady"
            @click="handleSubmit"
          >
            {{ submitting ? "保存中..." : createdInvoiceId ? "完成" : "保存" }}
          </el-button>
        </div>
      </el-form>

      <!-- 发票附件（编辑模式 / 新建保存后显示） -->
      <div v-if="isEdit" class="mt-8">
        <el-divider content-position="left">
          <h3 class="text-lg font-semibold">发票附件</h3>
        </el-divider>

        <el-alert
          v-if="createdInvoiceId"
          type="success"
          :closable="false"
          show-icon
          class="mb-4"
          title="发票已创建，请上传发票文件"
          description="上传完成后点击上方「完成」保存修改并返回发票列表。"
        />

        <!-- 文件上传 -->
        <div class="mb-4">
          <FileUpload
            :upload-url="`/invoices/${invoiceId}/attachments`"
            @success="handleAttachmentUpload"
            @error="handleUploadError"
          />
        </div>

        <!-- 附件列表 -->
        <AttachmentList
          :attachments="attachments"
          :loading="attachmentsLoading"
          attachment-type="invoice"
          @delete="handleDeleteAttachment"
          @refresh="fetchAttachments"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted, computed } from "vue";
import { useRouter, useRoute } from "vue-router";
import { ElMessage, type FormInstance, type FormRules } from "element-plus";
import { Document, Money, Calendar, Memo } from "@element-plus/icons-vue";
import { invoiceApi, contractApi } from "@/api";
import { attachmentApi } from "@/api/attachment";
import type {
  CreateInvoiceDto,
  InvoicePlanAllocationItem,
  Contract,
  Customer,
  ContractInvoicePlan,
} from "@/api/types";
import type { Attachment } from "@/api/attachment";
import ContractSelect from "@/components/ContractSelect.vue";
import CustomerSelect from "@/components/CustomerSelect.vue";
import FileUpload from "@/components/FileUpload.vue";
import AttachmentList from "@/components/AttachmentList.vue";

const router = useRouter();
const route = useRoute();

// 表单引用
const formRef = ref<FormInstance>();

// 状态
const loading = ref(false);
const submitting = ref(false);
const selectedCustomerId = ref<number | null>(null);
const linkedCustomer = ref('');
const linkedContract = ref('');
const invoiceReady = ref(!route.params.id);
const allocationsChanged = ref(false);
let planRequest = 0;
const attachments = ref<Attachment[]>([]);
const attachmentsLoading = ref(false);
const contractInvoicePlans = ref<ContractInvoicePlan[]>([]);
const isVoided = ref(false);
// 新建保存后停留在本页继续上传附件，记录新发票 ID
const createdInvoiceId = ref(0);

// 计算属性
const isEdit = computed(
  () => !!route.params.id || !!createdInvoiceId.value
);
const invoiceId = computed(
  () => Number(route.params.id) || createdInvoiceId.value
);

// 表单数据
type InvoiceForm = Omit<CreateInvoiceDto, "issue_date" | "due_date"> & {
  issue_date: Date | string | null;
  due_date: Date | string | null;
};

const form = reactive<InvoiceForm>({
  contract_id: 0,
  amount: 0,
  tax_rate: 0,
  issue_date: "",
  due_date: "",
  description: "",
  notes: "",
});

// 开票计划分摊行
interface PlanAllocationRow {
  plan_id: number;
  phase_name: string;
  planned_amount: number;
  allocated_this_plan: number;
  enabled: boolean;
  allocated_amount: number;
}

const planAllocationRows = ref<PlanAllocationRow[]>([]);

const allocationTotal = computed(() =>
  planAllocationRows.value
    .filter(row => row.enabled)
    .reduce((sum, row) => sum + (Number(row.allocated_amount) || 0), 0)
);

const allocationExceedsInvoice = computed(
  () => Math.round(allocationTotal.value * 100) > Math.round(totalAmount.value * 100)
);

const onPlanAllocationToggle = (row: PlanAllocationRow) => {
  allocationsChanged.value = true;
  if (row.enabled && !(Number(row.allocated_amount) > 0)) {
    // 勾选后默认带出「发票未分摊额」与「该期剩余」的较小值
    const remainingInvoice = Math.max(0, totalAmount.value - allocationTotal.value);
    row.allocated_amount = Number(
      Math.min(remainingInvoice || totalAmount.value, row.planned_amount || remainingInvoice)
        .toFixed(2)
    );
  }
  if (!row.enabled) {
    row.allocated_amount = 0;
  }
};

const onPlanAllocationAmountChange = () => {
  allocationsChanged.value = true;
};

const buildAllocationRows = (
  plans: ContractInvoicePlan[],
  existing?: InvoicePlanAllocationItem[]
) => {
  const existingMap = new Map(
    (existing || []).map(item => [item.plan_id, Number(item.allocated_amount) || 0])
  );
  planAllocationRows.value = (plans || []).map(plan => {
    const amount = existingMap.get(plan.id) || 0;
    return {
      plan_id: plan.id,
      phase_name: plan.phase_name,
      planned_amount: Number(plan.planned_amount || 0),
      allocated_this_plan: Number(plan.actual_invoiced_amount || 0),
      enabled: amount > 0,
      allocated_amount: amount,
    };
  });
};

// 计算税额和总额
const taxAmount = computed(() => {
  return (form.amount * (form.tax_rate || 0)) / 100;
});

const totalAmount = computed(() => {
  return form.amount + taxAmount.value;
});

// 验证规则
const rules: FormRules = {
  contract_id: [{ required: true, message: "请选择合同", trigger: "change" }],
  amount: [{ required: true, message: "请输入发票金额", trigger: "blur" }],
  issue_date: [
    { required: true, message: "请选择开票日期", trigger: "change" },
  ],
};

const formatPlanAmount = (amount: number | undefined | null) => {
  if (!amount) return "0.00";
  return new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
};

// 处理客户选择变化
const handleCustomerChange = (
  customerId: number | null,
  customer: Customer | null
) => {
  selectedCustomerId.value = customerId;
  ++planRequest;
  contractInvoicePlans.value = [];
  planAllocationRows.value = [];
  // 当客户变化时，重置合同选择
  if (form.contract_id !== 0) {
    form.contract_id = 0;
    ElMessage.info("已重置合同选择，请重新选择该客户下的合同");
  }
  console.log("Selected customer:", customer);
};

// 处理合同选择变化
const handleContractChange = async (
  contractId: number | null,
  contract: Contract | null
) => {
  form.contract_id = contractId || 0;
  const request = ++planRequest;
  contractInvoicePlans.value = [];
  planAllocationRows.value = [];

  // 如果选择了合同，自动设置客户
  if (contract && contract.customer) {
    selectedCustomerId.value = contract.customer.id;
  }

  // 加载该合同下的开票计划列表（用于绑定发票）
  if (contractId) {
    try {
      const res = await contractApi.getContractById(contractId);
      if (request !== planRequest || contractId !== form.contract_id) return;
      if (res.success && res.data && Array.isArray(res.data.invoice_plans)) {
        contractInvoicePlans.value = res.data.invoice_plans;
        buildAllocationRows(res.data.invoice_plans);
      }
    } catch (error) {
      console.error("Failed to fetch contract invoice plans:", error);
    }
  }

  console.log("Selected contract:", contract);
};

// 计算总额
const calculateTotal = () => {
  // 这个方法会触发计算属性的重新计算
};

// 格式化日期为 yyyy-MM-dd 格式
const formatDate = (date: Date | string | null): string => {
  if (!date) return "";
  const d = new Date(date);
  if (isNaN(d.getTime())) return "";

  // 获取本地时间的年月日，格式化为 yyyy-MM-dd
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
};

// 解析日期字符串为 Date 对象，处理时区问题
const parseDate = (dateStr?: string): Date | null => {
  if (!dateStr) return null;

  // 如果是 YYYY-MM-DD HH:mm:ss 格式，直接创建 Date 对象
  // 如果是 ISO 格式，需要转换为本地时间
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return null;

  return date;
};

// 获取发票详情（编辑模式）
const fetchInvoice = async () => {
  if (!isEdit.value) return;

  try {
    loading.value = true;
    const response = await invoiceApi.getInvoiceById(invoiceId.value);

    if (response.success && response.data) {
      const invoiceData = response.data;

      // 检查是否已作废（后端终态：status === 'cancelled'）
      if (invoiceData.status === "cancelled") {
        isVoided.value = true;
        ElMessage.warning("该发票已作废，无法编辑");
        router.replace(`/invoices/${invoiceId.value}`);
        return;
      }

      // 仅取 DTO 允许字段，防止伪造 id/kit_id/void/bad_debt
      form.contract_id = invoiceData.contract_id || 0;
      const plans = invoiceData.contract?.invoice_plans;
      const existing = invoiceData.plan_allocations;
      if (!Array.isArray(plans) || !Array.isArray(existing) ||
          existing.some(row => !plans.some(plan => plan.id === row.plan_id))) {
        ElMessage.error('开票计划或分摊未完整加载，请刷新后再编辑');
        return;
      }
      linkedCustomer.value = invoiceData.contract?.customer?.name || '';
      linkedContract.value = invoiceData.contract?.title || '';
      contractInvoicePlans.value = plans;
      buildAllocationRows(plans, existing);
      invoiceReady.value = true;
      form.amount = Number(invoiceData.amount || 0);
      form.tax_rate = Number(invoiceData.tax_rate || 0);
      form.issue_date = parseDate(invoiceData.issue_date) || "";
      form.due_date = parseDate(invoiceData.due_date) || "";
      form.description = invoiceData.description || "";
      form.notes = invoiceData.notes || "";

      // 设置客户信息
      if (invoiceData.contract && invoiceData.contract.customer) {
        selectedCustomerId.value = invoiceData.contract.customer.id;
      }
    }
  } catch (error) {
    console.error("Failed to fetch invoice:", error);
    ElMessage.error("获取发票信息失败");
  } finally {
    loading.value = false;
  }
};

// 提交表单
const handleSubmit = async () => {
  if (!formRef.value || isVoided.value || loading.value || submitting.value || !invoiceReady.value) return;
  submitting.value = true;

  try {
    if (!(await formRef.value.validate())) return;

    if (allocationExceedsInvoice.value) {
      ElMessage.warning(
        `计划分摊合计 ¥${formatPlanAmount(allocationTotal.value)} 超过发票总额 ¥${formatPlanAmount(totalAmount.value)}`
      );
      return;
    }

    // 计划分摊：仅提交启用且金额大于 0 的行
    const plan_allocations = planAllocationRows.value
      .filter(row => row.enabled && Number(row.allocated_amount) > 0)
      .map(row => ({
        plan_id: row.plan_id,
        allocated_amount: Number(Number(row.allocated_amount).toFixed(2)),
      }));

    // 格式化日期字段
    const submitData: CreateInvoiceDto = {
      ...form,
      ...(!isEdit.value || allocationsChanged.value ? { plan_allocations } : {}),
      issue_date: formatDate(form.issue_date),
      due_date: formatDate(form.due_date),
    };

    let response;
    if (isEdit.value) {
      response = await invoiceApi.updateInvoice(
        invoiceId.value,
        submitData,
      );
    } else {
      response = await invoiceApi.createInvoice(submitData);
    }

    if (response.success) {
      if (isEdit.value) {
        ElMessage.success("更新成功");
        router.push("/invoices");
        return;
      }

      // 新建成功：停留在本页，直接进入可上传附件状态，
      // 避免「保存 → 回列表 → 再点编辑 → 才能传附件」的往返
      const newId = Number((response.data as any)?.id || 0);
      if (newId) {
        linkedCustomer.value = response.data?.contract?.customer?.name || String(selectedCustomerId.value);
        linkedContract.value = response.data?.contract?.title || String(form.contract_id);
        allocationsChanged.value = false;
        createdInvoiceId.value = newId;
        await fetchAttachments();
        ElMessage.success("发票已创建，可继续上传附件");
      } else {
        ElMessage.success("创建成功");
        router.push("/invoices");
      }
    }
  } catch (error) {
    console.error("Failed to submit form:", error);
  } finally {
    submitting.value = false;
  }
};

// 返回上一页
const goBack = () => {
  router.go(-1);
};

// 获取附件列表
const fetchAttachments = async () => {
  if (!isEdit.value) return;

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
onMounted(async () => {
  if (isEdit.value) {
    await fetchInvoice();
    await fetchAttachments();
  } else {
    // 新建模式下，检查是否有预填的合同ID
    const contractId = route.query.contractId;
    if (contractId) {
      const id = Number(contractId);
      form.contract_id = id;

      // 获取合同详情以自动填充客户信息和开票计划
      try {
        loading.value = true;
        const response = await contractApi.getContractById(id);
        if (response.success && response.data) {
          const contract = response.data;
          if (contract.customer) {
            selectedCustomerId.value = contract.customer.id;
          }
          if (Array.isArray(contract.invoice_plans)) {
            contractInvoicePlans.value = contract.invoice_plans;
            buildAllocationRows(contract.invoice_plans);
          }

          // 从开票计划行「开票」进入：预填该期分摊与开票日期
          const planId = Number(route.query.planId || 0);
          if (planId) {
            const amountParam = Number(route.query.amount || 0);
            const issueDateParam = String(route.query.issueDate || "");

            if (amountParam > 0) {
              form.amount = amountParam;
            }
            if (issueDateParam) {
              form.issue_date = parseDate(issueDateParam) || "";
            }

            const target = planAllocationRows.value.find(
              item => item.plan_id === planId
            );
            if (target) {
              target.enabled = true;
              target.allocated_amount = Number(
                (amountParam || target.planned_amount || 0).toFixed(2)
              );
            }
          }
        }
      } catch (error) {
        console.error("Failed to fetch contract details:", error);
      } finally {
        loading.value = false;
      }
    }
  }
});
</script>

<style scoped>
.plan-allocation-box {
  width: 100%;
}

.plan-allocation-tip {
  font-size: 12px;
  color: #909399;
  margin-bottom: 8px;
}

.plan-meta {
  display: block;
  font-size: 12px;
  color: #909399;
}

.plan-allocation-summary {
  margin-top: 8px;
  font-size: 13px;
  color: #606266;
}

.text-primary {
  color: #409eff;
  font-weight: 600;
}

.text-danger {
  color: #f56c6c;
  font-weight: 600;
}
/* 表单容器 */
.invoice-form-container {
  max-width: 1200px;
  margin: 0 auto;
  background: white;
  border-radius: 16px;
  padding: 32px;
  box-shadow: 0 2px 12px rgba(15, 23, 42, 0.08);
  animation: fadeIn 0.3s ease-out;
}

@keyframes fadeIn {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* 表单头部 */
.form-header {
  margin-bottom: 32px;
  padding-bottom: 24px;
  border-bottom: 2px solid #f5f7fa;
}

.form-title {
  font-size: 1.75rem;
  font-weight: 700;
  color: #303133;
  margin-bottom: 8px;
}

.form-description {
  font-size: 0.875rem;
  color: #909399;
  line-height: 1.5;
}

/* 表单分组 */
.form-section {
  background: #f5f7fa;
  border-radius: 12px;
  padding: 24px;
  margin-bottom: 24px;
  border: 1px solid rgba(15, 23, 42, 0.06);
  transition: all 0.3s ease;
}

.form-section:hover {
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.06);
}

.section-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 1.125rem;
  font-weight: 600;
  color: #303133;
  margin-bottom: 20px;
}

.section-title .el-icon {
  font-size: 20px;
  color: #409eff;
}

/* 表单网格 */
.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 20px;
}

.form-item-full {
  grid-column: 1 / -1;
}

/* Element Plus 增强 */
:deep(.el-form-item__label) {
  font-size: 0.875rem;
  font-weight: 600;
  color: #303133;
  margin-bottom: 8px;
}

:deep(.el-input__wrapper) {
  border-radius: 8px;
  box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.1) inset;
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

:deep(.el-input__wrapper:hover) {
  box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.2) inset;
}

:deep(.el-input__wrapper.is-focus) {
  box-shadow: 0 0 0 2px #409eff inset;
}

:deep(.el-textarea__inner) {
  border-radius: 8px;
  border: 1px solid rgba(15, 23, 42, 0.1);
  transition: all 0.2s ease;
}

:deep(.el-textarea__inner:focus) {
  border-color: #409eff;
  box-shadow: 0 0 0 3px rgba(64, 158, 255, 0.1);
}

/* 表单操作按钮 */
.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  padding-top: 24px;
  margin-top: 24px;
  border-top: 2px solid #f5f7fa;
}

.form-actions .el-button {
  min-width: 120px;
  height: 44px;
  font-weight: 600;
  border-radius: 8px;
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

.form-actions .el-button--primary:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(64, 158, 255, 0.3);
}

/* 响应式 */
@media (max-width: 768px) {
  .invoice-form-container {
    padding: 20px;
  }

  .form-grid {
    grid-template-columns: 1fr;
  }

  .form-actions {
    flex-direction: column-reverse;
  }

  .form-actions .el-button {
    width: 100%;
  }
}
</style>
