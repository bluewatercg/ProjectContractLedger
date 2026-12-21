<template>
  <div class="page-container">
    <div class="page-header">
      <h2 class="page-title">{{ isEdit ? "编辑发票" : "新建发票" }}</h2>
      <el-button @click="goBack">返回</el-button>
    </div>
    <div class="invoice-layout">
      <el-form
        ref="formRef"
        :model="form"
        :rules="rules"
        label-position="top" class="invoice-fields"
        v-loading="loading"
      >
        <!-- 关联合同 -->
        <div class="form-section">
          <h3 class="section-title">关联合同
          </h3>
          <div class="form-grid" :inert="submitting">
            <el-form-item
              label="客户"
              prop="customer_id"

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

        <!-- 金额与税额 -->
        <div class="form-section">
          <h3 class="section-title">金额与税额
          </h3>
          <div class="form-grid">
            <el-form-item label="发票金额（未税）" prop="amount">
              <el-input-number :controls="false"
                v-model="form.amount"
                :min="0"
                :precision="2"
                style="width: 100%"
                placeholder="请输入发票金额"
                @change="calculateTotal"
              />
            </el-form-item>

            <el-form-item label="税率(%)" prop="tax_rate">
              <el-input-number :controls="false"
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
              <el-input-number :controls="false"
                :model-value="taxAmount"
                disabled
                :precision="2"
                style="width: 100%"
              />
            </el-form-item>

            <el-form-item label="含税总额">
              <el-input-number :controls="false"
                :model-value="totalAmount"
                disabled
                :precision="2"
                style="width: 100%"
              />
            </el-form-item>

          </div>
        </div>

        <!-- 开票与收款日期 -->
        <div class="form-section">
          <h3 class="section-title">开票与收款日期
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
          <h3 class="section-title">描述与备注
          </h3>
          <div class="form-grid">
            <el-form-item
              label="发票描述"
              prop="description"

            >
              <el-input
                v-model="form.description"
                type="textarea"
                :rows="2"
                placeholder="请输入发票描述（发票号等）"
              />
            </el-form-item>

            <el-form-item label="备注" prop="notes" >
              <el-input
                v-model="form.notes"
                type="textarea"
                :rows="2"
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

      <aside>
        <section class="invoice-panel">
          <h3>开票计划分摊</h3>
          <template v-if="contractInvoicePlans.length">
            <p>{{ isEdit ? '未修改时保留原分摊；关闭全部期次并保存会清空分摊。' : '可只分摊部分金额，合计不超过含税总额。' }}</p>
            <div v-for="row in planAllocationRows" :key="row.plan_id" class="phase">
              <el-switch v-model="row.enabled" :aria-label="row.phase_name" @change="onPlanAllocationToggle(row)" />
              <strong>{{ row.phase_name }}</strong>
              <el-input-number v-model="row.allocated_amount" :controls="false" :aria-label="`${row.phase_name}计入本期`" :min="0" :precision="2" :disabled="!row.enabled" @change="onPlanAllocationAmountChange" />
              <small>计划 ¥{{ formatPlanAmount(row.planned_amount) }} · 已开 ¥{{ formatPlanAmount(row.allocated_this_plan || 0) }}</small>
            </div>
            <p :class="{ 'text-danger': allocationExceedsInvoice }">已分摊 ¥{{ formatPlanAmount(allocationTotal) }} / ¥{{ formatPlanAmount(totalAmount) }}</p>
            <strong>未分摊 ¥{{ formatPlanAmount(Math.max(0, totalAmount - allocationTotal)) }}</strong>
          </template>
          <p v-else>{{ form.contract_id ? '暂无开票计划' : '选择合同后可查看开票计划' }}</p>
          <p v-if="!isEdit">保存发票后，可关联已有收款或上传附件。</p>
        </section>
        <section v-if="isEdit" class="invoice-panel">
          <h3>发票附件</h3>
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
        </section>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted, computed } from "vue";
import { useRouter, useRoute } from "vue-router";
import { ElMessage, type FormInstance, type FormRules } from "element-plus";
import { invoiceApi, contractApi } from "@/api";
import { attachmentApi } from "@/api/attachment";
import { useKitStore } from "@/stores/kit";
import { contractLabel, customerName, matchesRecord } from "@/views/contracts/labels";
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
const kitStore = useKitStore();
const kitId = kitStore.currentKitId;

// 表单引用
const formRef = ref<FormInstance>();

// 状态
const loading = ref(false);
const submitting = ref(false);
const selectedCustomerId = ref<number | null>(null);
const selectedCustomer = ref<Customer | null>(null);
const selectedContract = ref<Contract>();
const linkedContract = computed(() => contractLabel(selectedContract.value));
const linkedCustomer = computed(() => {
  const contract = selectedContract.value;
  if (!contract) return "客户信息不可用";
  return customerName(contract) || customerName(contract, selectedCustomer.value) || "客户信息不可用";
});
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
      phase_name: plan.phase_name?.trim() || "开票计划名称不可用",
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
  selectedCustomer.value = customer;
  selectedContract.value = undefined;
  ++planRequest;
  contractInvoicePlans.value = [];
  planAllocationRows.value = [];
  // 当客户变化时，重置合同选择
  if (form.contract_id !== 0) {
    form.contract_id = 0;
    ElMessage.info("已重置合同选择，请重新选择该客户下的合同");
  }
};

const rememberContract = (contract: Contract | null | undefined) => {
  if (!contract || kitId !== kitStore.currentKitId || !matchesRecord(contract, form.contract_id, kitId)) return;
  selectedContract.value = contract;
  if (!isEdit.value) selectedCustomerId.value = contract.customer_id;
  if (customerName(contract)) selectedCustomer.value = contract.customer ?? null;
  return contract.invoice_plans?.filter(plan =>
    plan.contract_id === contract.id && (plan.kit_id == null || plan.kit_id === kitId)
  );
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

  selectedContract.value = undefined;
  if (contractId) rememberContract(contract);

  // 加载该合同下的开票计划列表（用于绑定发票）
  if (contractId) {
    try {
      const res = await contractApi.getContractById(contractId);
      if (request !== planRequest || contractId !== form.contract_id) return;
      const plans = res.success && rememberContract(res.data);
      if (plans) {
        contractInvoicePlans.value = plans;
        buildAllocationRows(plans);
      }
    } catch (error) {
      console.error("Failed to fetch contract invoice plans:", error);
    }
  }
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
      if (kitId !== kitStore.currentKitId || !matchesRecord(invoiceData, invoiceId.value, kitId)) return;

      // 检查是否已作废（后端终态：status === 'cancelled'）
      if (invoiceData.status === "cancelled") {
        isVoided.value = true;
        ElMessage.warning("该发票已作废，无法编辑");
        router.replace(`/invoices/${invoiceId.value}`);
        return;
      }

      // 仅取 DTO 允许字段，防止伪造 id/kit_id/void/bad_debt
      form.contract_id = invoiceData.contract_id || 0;
      const plans = rememberContract(invoiceData.contract);
      const existing = invoiceData.plan_allocations;
      if (!Array.isArray(plans) || !Array.isArray(existing) ||
          existing.some(row => !plans.some(plan => plan.id === row.plan_id))) {
        ElMessage.error('开票计划或分摊未完整加载，请刷新后再编辑');
        return;
      }
      contractInvoicePlans.value = plans;
      buildAllocationRows(plans, existing);
      invoiceReady.value = true;
      form.amount = Number(invoiceData.amount || 0);
      form.tax_rate = Number(invoiceData.tax_rate || 0);
      form.issue_date = parseDate(invoiceData.issue_date) || "";
      form.due_date = parseDate(invoiceData.due_date) || "";
      form.description = invoiceData.description || "";
      form.notes = invoiceData.notes || "";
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

    if (kitId !== kitStore.currentKitId) return;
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
        // 创建接口通常只返回发票，保留选择或预填时加载的同一合同和客户。
        const saved = response.data?.contract;
        if (saved && matchesRecord(saved, submitData.contract_id, kitId)) {
          if (saved.title?.trim() || !selectedContract.value) selectedContract.value = saved;
          if (customerName(saved)) selectedCustomer.value = saved.customer ?? null;
        }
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
      const request = ++planRequest;

      // 获取合同详情以自动填充客户信息和开票计划
      try {
        loading.value = true;
        const response = await contractApi.getContractById(id);
        if (request !== planRequest || form.contract_id !== id) return;
        if (response.success && response.data && kitId === kitStore.currentKitId && matchesRecord(response.data, id, kitId)) {
          const plans = rememberContract(response.data);
          if (plans) {
            contractInvoicePlans.value = plans;
            buildAllocationRows(plans);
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
.invoice-layout { display: grid; grid-template-columns: minmax(0, 2fr) minmax(330px, 1fr); gap: 20px; align-items: start; }
.invoice-fields, .invoice-panel { border: 1px solid var(--color-border-base); border-radius: 14px; background: var(--color-bg-container); min-width: 0; overflow-wrap: anywhere; padding: 20px 24px; }
aside { min-width: 0; display: grid; gap: 18px; grid-template-columns: minmax(0, 1fr); }
h3 { font-size: 16px; font-weight: 600; margin: 0 0 16px; }
.form-section + .form-section, .form-actions { padding-top: 16px; border-top: 1px solid var(--color-border-base); }
.form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 20px; }
.form-grid > * { min-width: 0; }
.form-actions { display: flex; justify-content: flex-end; }
.phase { display: grid; grid-template-columns: auto minmax(0, 1fr) minmax(125px, 46%); gap: 6px 10px; align-items: center; padding: 14px 0; border-bottom: 1px solid var(--color-border-lighter); }
.phase small { grid-column: 1 / -1; }
.phase :deep(.el-input-number) { width: 100%; }
p, small { color: var(--color-text-secondary); font-size: 13px; line-height: 1.6; }
p { margin: 12px 0; }
.text-danger { color: var(--el-color-danger); }
@media (max-width: 1120px) {
  .invoice-layout { grid-template-columns: minmax(0, 1fr); }
  .invoice-fields, .invoice-panel { padding: 16px; }
}
@media (max-width: 640px) { .form-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
