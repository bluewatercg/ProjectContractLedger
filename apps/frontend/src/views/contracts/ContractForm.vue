<template>
  <div class="page-container">
    <div class="contract-editor" :class="{split: isEdit || (step === 1 && renewalSource)}">
      <div class="page-header">
        <div>
          <h2 class="page-title">{{ isEdit ? '编辑合同' : step === 2 ? (form.contract_type === 'renewal' ? '核对续签资料' : '核对合同资料') : step === 1 ? `新建${contractTypeText}` : '新建合同' }}</h2>
          <p v-if="isEdit && contractData">{{ contractLabel(contractData) }} · 客户：{{ customerDisplayName }}</p>
          <p v-else-if="form.customer_id">客户：{{ customerDisplayName }}</p>
        </div>
        <el-button v-if="isEdit" @click="$router.push(`/contracts/${contractId}`)">返回合同详情</el-button>
        <el-button v-else-if="step === 0" @click="$router.push('/contracts')">返回合同列表</el-button>
        <el-button v-else @click="goBack">取消</el-button>
      </div>

      <!-- 三步向导（仅新建模式） -->
      <el-steps
        v-if="!isEdit"
        :active="step"
        finish-status="success"
        align-center
        class="wizard-steps"
      >
        <el-step title="合同用途" />
        <el-step title="填写信息" />
        <el-step title="确认提交" />
      </el-steps>

      <el-form
        ref="formRef"
        :model="form"
        :rules="rules"
        label-position="top"
        v-loading="loading"
      >
        <!-- Step 1: 合同用途 -->
        <div v-if="!isEdit && step === 0" class="form-section">
          <h3 class="section-title">
            <el-icon><Document /></el-icon>
            选择合同用途
          </h3>
          <el-radio-group v-model="form.contract_type" class="purpose-group">
            <el-radio-button label="main">
              <span class="purpose-label">主合同</span>
              <span class="purpose-desc"
                >与客户的主体合作合同（如项目开发、整体服务）</span
              >
            </el-radio-button>
            <el-radio-button label="maintenance">
              <span class="purpose-label">运维合同</span>
              <span class="purpose-desc">依附于主合同的运维/服务合同</span>
            </el-radio-button>
            <el-radio-button label="supplement">
              <span class="purpose-label">补充协议</span>
              <span class="purpose-desc">对主合同条款的补充或变更</span>
            </el-radio-button>
            <el-radio-button label="renewal">
              <span class="purpose-label">续签合同</span>
              <span class="purpose-desc"
                >对同一客户同一业务的到期续签，需选择被续签的旧合同</span
              >
            </el-radio-button>
            <el-radio-button label="standalone">
              <span class="purpose-label">独立合同</span>
              <span class="purpose-desc">不依赖其他合同的独立项目</span>
            </el-radio-button>
          </el-radio-group>
          <div class="step-actions">
            <el-button @click="goBack">取消</el-button>
            <el-button type="primary" :disabled="loading" @click="nextStep">下一步</el-button>
          </div>
        </div>

        <!-- Edit 模式或 Step 2: 填写信息 -->
        <template v-if="isEdit || step === 1">
          <div class="form-section">
            <h3 class="section-title">
              <el-icon><Document /></el-icon>
              基本信息
            </h3>
            <div class="form-grid">
              <el-form-item
                label="客户"
                prop="customer_id"
              >
                <CustomerSelect
                  v-model="form.customer_id"
                  :initial-customer="selectedCustomer"
                  placeholder="请选择客户（支持搜索）"
                  @change="handleCustomerChange"
                />
              </el-form-item>

              <el-form-item
                v-if="form.contract_type === 'renewal'"
                label="被续签的旧合同"
                prop="previous_contract_id"
                :rules="[{ required: true, message: '请选择需要续签的旧合同', trigger: 'change' }]"
                class="form-item-full"
              >
                <el-select
                  v-model="form.previous_contract_id"
                  filterable
                  clearable
                  :disabled="!form.customer_id"
                  :placeholder="form.customer_id ? '请选择被续签的旧合同' : '请先选择客户'"
                  style="width: 100%"
                  :loading="oldContractsLoading"
                  no-data-text="该客户暂无可续签的合同"
                >
                  <el-option
                    v-for="c in oldContracts"
                    :key="c.id"
                    :label="`${c.contract_number} - ${c.title}`"
                    :value="c.id"
                  />
                </el-select>
                <div v-if="oldContractsFailed" class="form-tip" role="alert">
                  旧合同加载失败
                  <el-button link type="primary" @click="fetchOldContracts()">重试</el-button>
                </div>
                <div v-else-if="!isEdit" class="form-tip" role="status">
                  <el-icon><InfoFilled /></el-icon>
                  <span v-if="renewalSource">
                    原合同到期日：{{ renewalSource.end_date || '未填写' }}。请核对金额和条款，并填写新合同期限。
                  </span>
                  <span v-else>选择旧合同后自动带入基本信息、金额、条款和续签设置，已修改的内容会保留。</span>
                </div>
              </el-form-item>

              <el-form-item
                label="业务分类"
                prop="business_category_id"
              >
                <BusinessCategorySelect
                  ref="categorySelect"
                  v-model="form.business_category_id"
                  placeholder="请选择业务分类（可选）"
                  @change="(_, category) => selectedCategory = category"
                />
              </el-form-item>

              <el-form-item label="项目负责人" prop="project_owner">
                <el-input
                  v-model="form.project_owner"
                  placeholder="选填，例如张三负责销售和回款，李四负责实施"
                  maxlength="255"
                  clearable
                />
              </el-form-item>
              <el-form-item
                label="合同标题"
                prop="title"
                class="form-item-full"
              >
                <el-input v-model="form.title" placeholder="请输入合同标题" />
              </el-form-item>



              <el-form-item
                label="合同描述"
                prop="description"
                class="form-item-full"
              >
                <el-input
                  v-model="form.description"
                  type="textarea"
                  :rows="4"
                  placeholder="请输入合同描述"
                />
              </el-form-item>
            </div>
          </div>

          <div class="form-section">
            <h3 class="section-title">
              <el-icon><Money /></el-icon>
              金额与期限
            </h3>
            <div class="form-grid dates">
              <el-form-item label="合同金额" prop="total_amount">
                <el-input-number
                  v-model="form.total_amount"
                  :min="0"
                  :precision="2"
                  style="width: 100%"
                  placeholder="请输入合同金额"
                >
                  <template #prefix>
                    <span class="currency-symbol">¥</span>
                  </template>
                </el-input-number>
              </el-form-item>

              <el-form-item label="开始日期" prop="start_date">
                <el-date-picker
                  v-model="form.start_date"
                  type="date"
                  placeholder="请选择开始日期"
                  style="width: 100%"
                />
              </el-form-item>

              <el-form-item label="结束日期" prop="end_date">
                <el-date-picker
                  v-model="form.end_date"
                  type="date"
                  placeholder="请选择结束日期"
                  style="width: 100%"
                />
              </el-form-item>
            </div>
          </div>

          <!-- 续签设置（仅续签类型或主合同显示） -->
          <div
            v-if="
              form.contract_type === 'renewal' ||
              form.contract_type === 'main' ||
              form.contract_type === 'standalone' ||
              isEdit
            "
            class="form-section"
          >
            <h3 class="section-title">
              <el-icon><Refresh /></el-icon>
              续签设置
            </h3>
            <div class="form-grid">
              <el-form-item
                label="是否续签"
                prop="is_renewable"
              >
                <el-radio-group v-model="form.is_renewable">
                  <el-radio :label="false"
                    >一次性合同</el-radio
                  >
                  <el-radio :label="true"
                    >需要续签</el-radio
                  >
                </el-radio-group>
              </el-form-item>

              <el-form-item
                v-if="form.is_renewable"
                label="续签提醒"
                prop="renewal_reminder_days"
              >
                <el-select
                  v-model="form.renewal_reminder_days"
                  placeholder="请选择提醒时间"
                  style="width: 100%"
                >
                  <el-option label="提前5天提醒（紧急项目）" value="5" />
                  <el-option label="提前30天提醒（常规服务）" value="30" />
                  <el-option label="提前60天提醒（重要客户）" value="60" />
                </el-select>
                <div class="form-tip">
                  <el-icon><InfoFilled /></el-icon>
                  系统将在合同到期前按选定天数发送续签提醒
                </div>
              </el-form-item>

              <!-- 编辑模式下保留旧合同关联入口 -->
              <el-form-item
                v-if="isEdit && form.contract_type !== 'renewal'"
                label="关联旧合同"
                class="form-item-full"
              >
                <el-select
                  v-model="form.previous_contract_id"
                  filterable
                  clearable
                  placeholder="可选：关联已到期或已完成的旧合同"
                  style="width: 100%"
                  :loading="oldContractsLoading"
                >
                  <el-option
                    v-for="c in oldContracts"
                    :key="c.id"
                    :label="`${c.contract_number} - ${c.title}`"
                    :value="c.id"
                  />
                </el-select>
                <div class="form-tip">
                  <el-icon><InfoFilled /></el-icon>
                  关联旧合同后可追溯合同历史，支持选择本公司未被关联的其他合同
                </div>
              </el-form-item>
            </div>
          </div>

          <div class="form-section">
            <h3 class="section-title">
              <el-icon><Memo /></el-icon>
              合同条款与备注
            </h3>
            <div class="form-grid">
              <el-form-item
                label="合同条款"
                prop="terms"
                class="form-item-full"
              >
                <el-input
                  v-model="form.terms"
                  type="textarea"
                  :rows="6"
                  placeholder="请输入合同条款"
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

          <div class="step-actions">
            <el-button @click="goBack">取消</el-button>
            <el-button v-if="!isEdit" @click="prevStep">上一步</el-button>
            <el-button
              v-if="!isEdit"
              type="primary"
              :disabled="!!form.business_category_id && categorySelect?.loading"
              @click="nextStep"
            >下一步</el-button>
            <el-button
              v-else
              type="primary"
              :loading="submitting"
              @click="handleSubmit"
            >
              {{ submitting ? "保存中..." : "保存修改" }}
            </el-button>
          </div>
        </template>

        <!-- Step 3: 确认提交 -->
        <div v-if="!isEdit && step === 2" class="form-section">
          <h3 class="section-title">
            <el-icon><Memo /></el-icon>
            合同信息
          </h3>
          <el-descriptions :column="2">
            <el-descriptions-item label="合同用途">{{
              contractTypeText
            }}</el-descriptions-item>
            <el-descriptions-item label="客户">{{
              customerDisplayName
            }}</el-descriptions-item>
            <el-descriptions-item label="业务分类">{{
              businessCategoryName || "-"
            }}</el-descriptions-item>
            <el-descriptions-item label="合同标题">{{
              form.title || "-"
            }}</el-descriptions-item>
            <el-descriptions-item label="项目负责人" :span="2">{{
              form.project_owner?.trim() || "未填写"
            }}</el-descriptions-item>
            <el-descriptions-item label="合同金额"
              >¥{{
                formatCurrency(safeNumber(form.total_amount))
              }}</el-descriptions-item
            >
            <el-descriptions-item label="合同期限">
              {{ formatDisplayDate(form.start_date as any) }} ~
              {{ formatDisplayDate(form.end_date as any) }}
            </el-descriptions-item>
            <el-descriptions-item
              v-if="form.contract_type === 'renewal'"
              label="被续签旧合同"
            >
              {{ renewalOldContractTitle }}
            </el-descriptions-item>
            <el-descriptions-item label="是否续签">{{
              form.is_renewable ? "是" : "否"
            }}</el-descriptions-item>
            <el-descriptions-item v-if="form.is_renewable" label="续签提醒">
              提前 {{ form.renewal_reminder_days || "30" }} 天
            </el-descriptions-item>
            <el-descriptions-item
              v-if="form.description"
              label="合同描述"
              :span="2"
              ><div class="confirmation-multiline">{{ form.description }}</div></el-descriptions-item
            >
            <el-descriptions-item
              v-if="form.terms"
              label="合同条款"
              :span="2"
              ><div class="confirmation-multiline">{{ form.terms }}</div></el-descriptions-item
            >
            <el-descriptions-item v-if="form.notes" label="备注" :span="2">
              <div class="confirmation-multiline">{{ form.notes }}</div>
            </el-descriptions-item>
          </el-descriptions>
          <p v-if="form.contract_type === 'renewal'">保存后创建新合同，原合同及其收款记录保持不变。</p>
          <div class="step-actions">
            <el-button @click="goBack">取消</el-button>
            <el-button @click="prevStep">上一步</el-button>
            <el-button
              type="primary"
              :loading="submitting"
              @click="handleSubmit"
            >
              {{ submitting ? "保存中..." : form.contract_type === "renewal" ? "创建续签合同" : "创建合同" }}
            </el-button>
          </div>
        </div>
      </el-form>
      <aside v-if="isEdit && contractData">
        <h3>开票与收款</h3>
        <div class="stats-container">
          <div class="stat-card stat-card-blue">
            <div class="stat-label">正式发票数</div>
            <div class="stat-value">{{ contractData.invoiceCount ?? 0 }}</div>
          </div>
          <div class="stat-card stat-card-green">
            <div class="stat-label">已开票总额</div>
            <div class="stat-value">
              ¥{{ formatCurrency(contractData.invoicedAmount ?? 0) }}
            </div>
          </div>
          <div class="stat-card stat-card-purple">
            <div class="stat-label">未开票总额</div>
            <div class="stat-value">
              ¥{{ formatCurrency(contractData.uninvoicedAmount ?? 0) }}
            </div>
          </div>
          <div class="stat-card stat-card-orange">
            <div class="stat-label">已收款</div>
            <div class="stat-value">
              ¥{{ formatCurrency(contractData.paidAmount ?? 0) }}
            </div>
          </div>
          <div class="stat-card stat-card-red">
            <div class="stat-label">未收款</div>
            <div class="stat-value">
              ¥{{ formatCurrency(contractData.unpaidAmount ?? 0) }}
              <div v-if="contractData.overpaidAmount" class="text-sm">超收 ¥{{ formatCurrency(contractData.overpaidAmount) }}</div>
            </div>
          </div>
        </div>

      </aside>
      <aside v-else-if="!isEdit && step === 1 && renewalSource">
        <h3>续签来源</h3>
        <p>{{ renewalSource.contract_number }}</p>
        <strong>{{ renewalSource.title }}</strong>
        <p>原合同金额</p>
        <strong>¥{{ formatCurrency(safeNumber(renewalSource.total_amount)) }}</strong>
        <p>原合同到期日</p>
        <strong>{{ renewalSource.end_date || '-' }}</strong>
      </aside>

      <!-- 编辑模式下显示发票和收款信息 -->
      <div
        v-if="
          isEdit &&
          contractData &&
          contractData.invoices &&
          contractData.invoices.length > 0
        "
        class="mt-8"
      >
          <h3 class="text-lg font-semibold">发票与收款明细</h3>

        <el-table
          :data="contractData?.invoices || []"
          border
          style="width: 100%"
        >
          <el-table-column prop="invoice_number" label="发票编号" width="150">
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
              {{ formatDisplayDate(scope.row.issue_date) }}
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
              <div v-if="scope.row.payments && scope.row.payments.length > 0">
                <div
                  v-for="payment in scope.row.payments"
                  :key="payment.id"
                  class="payment-item"
                >
                  <div class="payment-header">
                    <div class="payment-amount">
                      <span class="amount-text"
                        >¥{{ formatCurrency(payment.amount) }}</span
                      >
                      <span class="date-text">{{
                        formatDisplayDate(payment.payment_date)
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
                        {{ getPaymentMethodText(payment.payment_method) }}
                      </el-tag>
                    </div>
                  </div>
                  <div v-if="payment.reference_number" class="reference-number">
                    参考号: {{ payment.reference_number }}
                  </div>
                </div>
                <div
                  v-if="balances.has(scope.row.id)"
                  class="payment-summary"
                >
                  已收 ¥{{ formatCurrency(balances.get(scope.row.id)?.paidAmount ?? 0) }} /
                  未收 ¥{{ formatCurrency(balances.get(scope.row.id)?.unpaidAmount ?? 0) }}
                  <span v-if="balances.get(scope.row.id)?.overpaidAmount">
                    / 超收 ¥{{ formatCurrency(balances.get(scope.row.id)?.overpaidAmount ?? 0) }}
                  </span>
                </div>
              </div>
              <div v-else class="text-gray-500 text-sm">暂无收款记录</div>
            </template>
          </el-table-column>
        </el-table>
      </div>

      <div
        v-else-if="
          isEdit &&
          contractData &&
          (!contractData.invoices || contractData.invoices.length === 0)
        "
        class="mt-8"
      >
          <h3 class="text-lg font-semibold">发票与收款明细</h3>
        <div class="text-center py-8 text-gray-500">
          <p>该合同暂无关联发票</p>
        </div>
      </div>

      <div v-if="isEdit && contractData" class="mt-8">
          <h3 class="text-lg font-semibold">合同附件</h3>

        <div class="mb-4">
          <FileUpload
            :upload-url="`/contracts/${contractId}/attachments`"
            @success="handleAttachmentUpload"
            @error="handleUploadError"
          />
        </div>

        <AttachmentList
          :attachments="attachments"
          :loading="attachmentsLoading"
          attachment-type="contract"
          @delete="handleDeleteAttachment"
          @refresh="fetchAttachments"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch } from "vue";
import { useRouter, useRoute } from "vue-router";
import { ElMessage, type FormInstance, type FormRules } from "element-plus";
import {
  InfoFilled,
  Document,
  Money,
  Refresh,
  Memo,
} from "@element-plus/icons-vue";
import { contractApi, customerApi } from "@/api";
import { attachmentApi } from "@/api/attachment";
import { useKitStore } from "@/stores/kit";
import { contractLabel, matchesRecord } from "./labels";
import type {
  BusinessCategory,
  CreateContractDto,
  UpdateContractDto,
  Customer,
  Contract,
} from "@/api/types";
import type { Attachment } from "@/api/attachment";
import CustomerSelect from "@/components/CustomerSelect.vue";
import FileUpload from "@/components/FileUpload.vue";
import AttachmentList from "@/components/AttachmentList.vue";
import BusinessCategorySelect from "@/components/BusinessCategorySelect.vue";
const router = useRouter();
const route = useRoute();
const kitStore = useKitStore();

const formRef = ref<FormInstance>();

const loading = ref(false);
const submitting = ref(false);
const contractData = ref<Contract | null>(null);
const attachments = ref<Attachment[]>([]);
const attachmentsLoading = ref(false);

const step = ref(0);

const oldContracts = ref<Contract[]>([]);
const oldContractsFailed = ref(false);
let oldContractsRequest = 0;
const oldContractsLoading = ref(false);

const selectedCustomer = ref<Customer | null>(null);
const categorySelect = ref<InstanceType<typeof BusinessCategorySelect>>();
const selectedCategory = ref<BusinessCategory | null>(null);

const isEdit = computed(() => !!route.params.id);
const contractId = computed(() => Number(route.params.id));

const safeNumber = (value: any): number => {
  if (value === null || value === undefined || value === "") return 0;
  const num = Number(value);
  return isNaN(num) ? 0 : num;
};

const balances = computed(() => new Map((contractData.value?.invoiceStats ?? []).map((item) => [item.id, item])));

const renewalFields = (source?: Contract) => ({
  title: source?.title ?? "",
  project_owner: source?.project_owner ?? "",
  business_category_id: source?.business_category_id ?? undefined,
  description: source?.description ?? "",
  total_amount: safeNumber(source?.total_amount),
  terms: source?.terms ?? "",
  is_renewable: source?.is_renewable ?? false,
  renewal_reminder_days: source?.renewal_reminder_days || "30",
});

const form = reactive<CreateContractDto>({
  customer_id: 0,
  previous_contract_id: null,
  ...renewalFields(),
  start_date: "",
  end_date: "",
  notes: "",
  contract_type: "main",
});

const rules: FormRules = {
  customer_id: [{ type: "number", min: 1, required: true, message: "请选择客户", trigger: "change" }],
  title: [{ required: true, message: "请输入合同标题", trigger: "blur" }],
  total_amount: [
    { required: true, message: "请输入合同金额", trigger: "blur" },
  ],
  start_date: [
    { required: true, message: "请选择开始日期", trigger: "change" },
  ],
  end_date: [{ required: true, message: "请选择结束日期", trigger: "change" }],
};

const contractTypeText = computed(() => {
  const map: Record<string, string> = {
    main: "主合同",
    maintenance: "运维合同",
    supplement: "补充协议",
    renewal: "续签合同",
    standalone: "独立合同",
  };
  return map[form.contract_type || "main"] || "主合同";
});

const renewalSource = computed(() =>
  oldContracts.value.find(c => c.id === form.previous_contract_id)
);

watch(renewalSource, (source, previous) => {
  if (isEdit.value) return;
  const before = renewalFields(previous);
  const next = renewalFields(source);
  for (const key of Object.keys(next) as (keyof typeof next)[]) {
    if ((form[key] ?? undefined) === before[key]) {
      Object.assign(form, { [key]: next[key] });
    }
  }
});

const renewalOldContractTitle = computed(() => {
  const found = renewalSource.value;
  return found ? `${found.contract_number} - ${found.title}` : "-";
});

const customerDisplayName = computed(() => {
  const id = form.customer_id;
  if (!id) return "-";
  const customer = selectedCustomer.value;
  return matchesRecord(customer, id, kitStore.currentKitId) && customer?.name?.trim()
    ? customer.name : "客户信息不可用";
});

const businessCategoryName = computed(() => {
  const id = form.business_category_id;
  if (!id) return "";
  if (selectedCategory.value?.id === id) return selectedCategory.value.name;
  const original = renewalSource.value?.businessCategory;
  return original?.id === id ? original.name : "分类不可用";
});

const handleCustomerChange = (
  _customerId: number | null,
  customer: Customer | null
) => {
  form.customer_id = _customerId || 0;
  selectedCustomer.value = customer;
  form.previous_contract_id = null;
  fetchOldContracts();
};

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat("zh-CN").format(amount);

const formatDisplayDate = (dateString: string) => {
  if (!dateString) return "-";
  return new Date(dateString).toLocaleDateString("zh-CN");
};

const getInvoiceStatusType = (status: string) => {
  const map: Record<string, string> = {
    draft: "info",
    sent: "warning",
    paid: "success",
    overdue: "danger",
    cancelled: "primary",
  };
  return map[status] || "info";
};

const getInvoiceStatusText = (status: string) => {
  const map: Record<string, string> = {
    draft: "草稿",
    sent: "已开票",
    paid: "已付款",
    overdue: "逾期",
    cancelled: "已作废",
  };
  return map[status] || status;
};

const getPaymentStatusType = (status: string) => {
  const map: Record<string, string> = {
    pending: "warning",
    completed: "success",
    failed: "danger",
  };
  return map[status] || "info";
};

const getPaymentStatusText = (status: string) => {
  const map: Record<string, string> = {
    pending: "待处理",
    completed: "已完成",
    failed: "失败",
  };
  return map[status] || status;
};

const getPaymentMethodText = (method: string) => {
  const map: Record<string, string> = {
    cash: "现金",
    bank_transfer: "银行转账",
    check: "支票",
    credit_card: "信用卡",
    other: "其他",
  };
  return map[method] || method;
};

const parseDate = (dateStr: string): Date | null => {
  if (!dateStr) return null;
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return null;
  return date;
};

const formatDate = (date: Date | string | null): string => {
  if (!date) return "";
  const d = new Date(date);
  if (isNaN(d.getTime())) return "";
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const fetchContract = async () => {
  if (!isEdit.value) return;
  try {
    loading.value = true;
    const response = await contractApi.getContractById(contractId.value);
    if (response.success && response.data) {
      const contract = response.data;
      if (!matchesRecord(contract, contractId.value, kitStore.currentKitId)) return;
      contractData.value = contract;
      selectedCustomer.value = contract.customer || null;
      Object.assign(form, {
        ...contract,
        project_owner: contract.project_owner ?? "",
        start_date: parseDate(contract.start_date),
        end_date: parseDate(contract.end_date),
        is_renewable: contract.is_renewable || false,
        renewal_reminder_days: contract.renewal_reminder_days || "30",
        contract_type: contract.contract_type || "main",
      });
    }
  } catch (error) {
    console.error("Failed to fetch contract:", error);
    ElMessage.error("获取合同信息失败");
  } finally {
    loading.value = false;
  }
};

const fetchOldContracts = async (sourceId?: number) => {
  const request = ++oldContractsRequest;
  const customerId = form.customer_id;
  oldContracts.value = [];
  oldContractsFailed.value = false;
  oldContractsLoading.value = false;
  if (!customerId || (!isEdit.value && form.contract_type !== 'renewal')) return;
  try {
    oldContractsLoading.value = true;
    const response = await contractApi.getPreviousContractOptions({
      customerId,
      currentContractId: isEdit.value ? contractId.value : undefined,
    });
    if (request !== oldContractsRequest) return;
    const kitId = kitStore.currentKitId || selectedCustomer.value?.kit_id;
    oldContracts.value = (response.data || []).filter(c =>
      c.customer_id === customerId && (!kitId || c.kit_id === kitId)
    );
    if (sourceId) {
      if (oldContracts.value.some(c => c.id === sourceId)) {
        form.previous_contract_id = sourceId;
      } else {
        ElMessage.warning('该合同已续签或不可用，请重新选择旧合同');
      }
    }
  } catch (error) {
    if (request !== oldContractsRequest) return;
    oldContractsFailed.value = true;
    console.error("Failed to fetch old contracts:", error);
  } finally {
    if (request === oldContractsRequest) oldContractsLoading.value = false;
  }
};

watch(
  () => form.contract_type,
  (type) => {
    if (!isEdit.value && type !== "renewal") {
      form.previous_contract_id = null;
    }
  }
);

const validateStep = async (s: number): Promise<boolean> => {
  if (!formRef.value) return true;
  if (s === 0) {
    if (!form.contract_type) {
      ElMessage.warning("请选择合同用途");
      return false;
    }
    return true;
  }
  try {
    await formRef.value.validate();
    return true;
  } catch {
    return false;
  }
};

const nextStep = async () => {
  const ok = await validateStep(step.value);
  if (!ok) return;
  if (step.value === 0 && form.contract_type === 'renewal' && !oldContracts.value.length) {
    fetchOldContracts();
  }
  step.value++;
};

const prevStep = () => {
  if (step.value > 0) step.value--;
};

const handleSubmit = async () => {
  if (loading.value || submitting.value) return;
  if (!isEdit.value && step.value < 2) {
    const ok = await validateStep(step.value);
    if (!ok) return;
    step.value++;
    return;
  }
  if (!formRef.value) return;
  submitting.value = true;
  try {
    await formRef.value.validate();
  } catch {
    submitting.value = false;
    return;
  }
  try {
    const submitData: any = {
      ...form,
      previous_contract_id: form.previous_contract_id ?? null,
      project_owner: form.project_owner?.trim() || null,
      start_date: formatDate(form.start_date),
      end_date: formatDate(form.end_date),
    };

    let response;
    if (isEdit.value) {
      response = await contractApi.updateContract(
        contractId.value,
        submitData as UpdateContractDto,
      );
    } else {
      response = await contractApi.createContract(submitData);
    }

    if (response.success) {
      ElMessage.success(isEdit.value ? "更新成功" : "创建成功");
      router.push("/contracts");
    } else {
      ElMessage.error(response.message || "保存失败，输入已保留，请修改后重试");
    }
  } catch (error: any) {
    console.error("Failed to submit form:", error);
    ElMessage.error(error?.message || "保存失败，输入已保留，请修改后重试");
  } finally {
    submitting.value = false;
  }
};

const goToViewInvoice = (invoiceId: number) =>
  router.push(`/invoices/${invoiceId}`);
const goBack = () => router.go(-1);

const fetchAttachments = async () => {
  if (!isEdit.value) return;
  try {
    attachmentsLoading.value = true;
    const response = await attachmentApi.getContractAttachments(
      contractId.value
    );
    if (response.success && response.data) attachments.value = response.data;
  } catch (error) {
    console.error("Failed to fetch attachments:", error);
    ElMessage.error("获取附件列表失败");
  } finally {
    attachmentsLoading.value = false;
  }
};

const handleAttachmentUpload = (attachment: Attachment) => {
  attachments.value.unshift(attachment);
  ElMessage.success("附件上传成功");
};

const handleUploadError = (error: any) => {
  console.error("Upload error:", error);
  ElMessage.error("附件上传失败");
};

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

const queryId = (value: unknown) =>
  typeof value === 'string' && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value))
    ? Number(value) : undefined;

onMounted(async () => {
  if (isEdit.value) {
    await fetchContract();
    await fetchOldContracts();
    await fetchAttachments();
    return;
  }

  const customerId = queryId(route.query.customerId);
  if (!customerId) return;
  const sourceId = queryId(route.query.previousContractId);
  try {
    loading.value = true;
    const { data: customer } = await customerApi.getCustomerById(customerId);
    if (customer?.id !== customerId || (kitStore.currentKitId && customer.kit_id !== kitStore.currentKitId)) {
      ElMessage.warning('当前套账下无法使用该客户，请重新选择');
      return;
    }
    selectedCustomer.value = customer;
    form.customer_id = customer.id;
    if (sourceId) {
      form.contract_type = 'renewal';
      step.value = 1;
      await fetchOldContracts(sourceId);
    }
  } catch (error) {
    console.error('Failed to load selected customer:', error);
  } finally {
    loading.value = false;
  }
});
</script>

<style scoped>
.contract-editor { display:grid; align-items:start; grid-template-columns:minmax(0,1fr); gap:20px; overflow-wrap:anywhere; }
.contract-editor.split { grid-template-columns:minmax(0,1fr) 27%; }
.page-header, .wizard-steps, .mt-8 { grid-column:1/-1; margin:0; }
.el-form, .mt-8, aside { background: var(--color-bg-container); border: 1px solid var(--color-border-base); border-radius: 14px; padding:22px; min-width:0; }
.wizard-steps { width:min(720px,100%); margin:0 auto; }
.form-section + .form-section, .step-actions { border-top:1px solid var(--color-border-base); padding-top:18px; }
.section-title, h3 { margin:0 0 18px; font-size:17px; display:flex; align-items:center; gap:8px; }
.section-title .el-icon { color:var(--color-primary); }
.form-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); column-gap:20px; }
.form-grid.dates { grid-template-columns:repeat(auto-fit,minmax(min(178px,100%),1fr)); }
.form-item-full { grid-column:1/-1; }
.form-tip, p, .stat-label { color:var(--color-text-secondary); font-size:13px; line-height:1.7; margin:6px 0; }
.purpose-group { display:grid; gap:14px; grid-template-columns:repeat(auto-fit,minmax(min(175px,100%),1fr)); margin:26px 0; }
.purpose-group .el-radio-button { height:100%; }
.purpose-group :deep(.el-radio-button__inner) { width:100%; height:100%; padding:24px 16px; white-space:normal; line-height:1.7; text-align:left; border-radius:12px; border:1px solid var(--color-border-base); }
.purpose-group :deep(.is-active .el-radio-button__inner) { background:var(--el-color-primary-light-9); color:var(--color-primary); border-color:var(--color-primary); box-shadow:none; }
.purpose-label { display:block; font-size:17px; font-weight:600; margin-bottom:10px; }
.purpose-desc { color:var(--color-text-secondary); }
.step-actions { display:flex; gap:10px; flex-wrap:wrap; justify-content:flex-end; }
.step-actions .el-button { margin:0; }
.confirmation-multiline { white-space:pre-wrap; }
.el-descriptions :deep(table) { table-layout:fixed; }
.stat-value { font-size:18px; font-weight:600; font-variant-numeric:tabular-nums; margin-bottom:18px; }
.payment-item { padding:8px 0; border-bottom:1px solid var(--color-border-base); }
.payment-amount, .payment-tags { display:flex; flex-wrap:wrap; gap:8px; }
.invoice-link { color:var(--color-primary); cursor:pointer; }
.mb-4 { margin-bottom:16px; }
@media(max-width:920px) { .contract-editor.split { grid-template-columns:minmax(0,1fr); } }
@media(max-width:650px) { .form-grid { grid-template-columns:minmax(0,1fr); } }
</style>
