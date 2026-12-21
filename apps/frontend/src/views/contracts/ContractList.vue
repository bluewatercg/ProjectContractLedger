<template>
  <div class="page-container">
    <div class="page-header">
      <div class="page-header-text">
        <h2 class="page-title">合同管理</h2>
        <p class="page-subtitle">共 {{ total }} 份合同，{{ contracts.length < total ? "已加载合同中" : "" }}{{ contracts.filter(c => (c.lifecycle_status || c.status) === "active").length }} 份履约中</p>
      </div>
      <el-button type="primary" @click="$router.push('/contracts/create')">
        <el-icon><Plus /></el-icon>
        新建合同
      </el-button>
    </div>

    <div class="ledger">
      <div class="table-toolbar">
        <div class="table-search">
          <el-input
            v-model="searchQuery"
            placeholder="搜索合同编号、标题或负责人"
            style="width: 250px"
            clearable
            @input="handleSearch"
          >
            <template #prefix>
              <el-icon><Search /></el-icon>
            </template>
          </el-input>
          <CustomerSelect
            v-model="customerFilter"
            placeholder="全部客户"
            width="190px"
            @change="handleCustomerFilter"
          />
          <el-select v-model="statusFilter" placeholder="履约状态" @change="handleFilter">
            <el-option v-for="option in contractStatusOptions" :key="option.value" :value="option.value" :label="option.value ? option.label : '履约状态'" />
          </el-select>
          <el-select v-model="billingStatusFilter" placeholder="财务状态" @change="handleFilter">
            <el-option v-for="option in billingStatusOptions" :key="option.value" :value="option.value" :label="option.value ? option.label : '财务状态'" />
          </el-select>
          <el-button @click="resetFilters">重置</el-button>
        </div>
        <div class="view-switcher">
          <el-segmented
            v-model="viewMode"
            :options="viewOptions"
            @change="handleViewModeChange"
          />
        </div>
      </div>
      <p v-if="billingStatusFilter === 'partial_invoice'" class="page-subtitle">
        已开票部分已结清，剩余合同金额尚未开票。
      </p>

      <div v-if="viewMode === 'card'">
        <SkeletonLoader
          v-if="loading && currentPage === 1"
          type="card"
          :rows="3"
        />
        <div
          v-else
          class="contracts-grid"
          v-infinite-scroll="loadMore"
          :infinite-scroll-disabled="disabled"
          :infinite-scroll-distance="200"
        >
          <ContractCard
            v-for="contract in contracts"
            :key="contract.id"
            :contract="contract"
            @view="viewContract"
            @edit="editContract"
            @invoice="goToInvoice"
            @payment="goToPayment"
            @delete="deleteContract"
          />

          <div
            v-if="!loading && contracts.length === 0"
            class="card-empty-state"
          >

            <div class="empty-text">{{ hasFilters ? '没有符合筛选条件的合同' : '还没有创建任何合同' }}</div>
            <el-button v-if="hasFilters" type="primary" size="large" @click="resetFilters">
              清空筛选
            </el-button>
            <el-button
              v-else
              type="primary"
              size="large"
              @click="$router.push('/contracts/create')"
            >
              新建第一个合同
            </el-button>
          </div>
        </div>
      </div>

      <div v-else>
        <SkeletonLoader
          v-if="loading && currentPage === 1"
          type="table"
          :rows="10"
          :columns="9"
        />
        <div
          v-else
          class="table-infinite-container"
          v-infinite-scroll="loadMore"
          :infinite-scroll-disabled="disabled"
        >
          <el-table
            :data="contracts"
            style="width: 100%"
            :row-class-name="getRowClassName"
          >
            <el-table-column label="合同 / 编号" min-width="160">
              <template #default="{ row }">
                <router-link class="contract-title" :to="`/contracts/${row.id}`" :title="row.title">{{ row.title }}</router-link>
                <small>{{ row.contract_number }}</small>
              </template>
            </el-table-column>
            <el-table-column label="客户 / 负责人" min-width="155">
              <template #default="{ row }">{{ customerName(row) || '—' }}<small>负责人：{{ row.project_owner || '未填写' }}</small><small>{{ row.businessCategory?.name }}</small></template>
            </el-table-column>
            <el-table-column label="合同总额" align="right" min-width="108">
              <template #default="{ row }"><strong>{{ formatCurrency(row.total_amount) }}</strong></template>
            </el-table-column>
            <el-table-column label="已开票" align="right" min-width="108">
              <template #default="{ row }">
                {{ formatCurrency(row.invoicedAmount) }}
                <progress v-if="row.total_amount > 0" :value="row.invoicedAmount || 0" :max="row.total_amount"
                  :aria-label="`开票率 ${getInvoicePercent(row.invoicedAmount, row.total_amount)}%`"
                  :title="`开票率 ${getInvoicePercent(row.invoicedAmount, row.total_amount)}%`" />
              </template>
            </el-table-column>
            <el-table-column label="票面待收" align="right" min-width="108">
              <template #default="{ row }">
                <span :class="{due: row.unpaidAmount > 0}">{{ formatCurrency(row.unpaidAmount) }}</span>
                <small v-if="row.overpaidAmount">超收 {{ formatCurrency(row.overpaidAmount) }}</small>
              </template>
            </el-table-column>
            <el-table-column label="财务状态" width="116">
              <template #default="{ row }">
                <el-tag :type="getBillingStatusType(row.billingStatus)" size="small">{{ row.billingStatusText || '-' }}</el-tag>
                <small>已收 {{ getPaymentPercent(row.paidAmount, row.total_amount) }}%</small>
              </template>
            </el-table-column>
            <el-table-column prop="status" label="履约 / 到期日" width="125">
              <template #default="{ row }">
                <el-tag :type="getStatusType(row.lifecycle_status || row.status)" size="small" round>{{
                  getStatusText(row.lifecycle_status || row.status)
                }}</el-tag>
                <small>{{ row.end_date || '—' }}</small>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="158" fixed="right">
              <template #default="{ row }">
                <div class="action-group">
                  <el-button link size="small" @click="viewContract(row.id)"
                    >查看</el-button
                  >
                  <el-button link
                    size="small"
                    type="primary"
                    @click="editContract(row.id)"
                    >编辑</el-button
                  >
                  <ContractRenewalButton :contract="row" size="small" plain />
                  <el-button link
                    v-if="row.uninvoicedAmount > 0 && row.status === 'active'"
                    size="small"
                    type="warning"
                    @click="goToInvoice(row.id)"
                    >去开票</el-button
                  >
                  <el-button link
                    v-if="row.unpaidAmount > 0 && row.invoicedAmount > 0"
                    size="small"
                    type="success"
                    @click="goToPayment(row.id)"
                    >去收款</el-button
                  >
                  <el-button link
                    size="small"
                    type="danger"
                    @click="deleteContract(row.id)"
                    >删除</el-button
                  >
                </div>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </div>

      <div class="load-more-status" v-if="contracts.length > 0">
        <p v-if="loading">加载中...</p>
        <p v-if="noMore">没有更多数据了</p>
      </div>

      <el-empty
        v-if="!loading && contracts.length === 0 && viewMode === 'table'"
        description="暂无合同数据"
        :image-size="200"
      >
        <el-button type="primary" @click="$router.push('/contracts/create')">
          新建合同
        </el-button>
      </el-empty>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, computed, watch } from "vue";
import { useRouter } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import { Plus, Search } from "@element-plus/icons-vue";
import { contractApi } from "@/api";
import { useKitStore } from "@/stores/kit";
import { customerName } from "./labels";
import CustomerSelect from "@/components/CustomerSelect.vue";
import { getStatusType, getStatusText, getBillingStatusType } from "@/utils/contract-status";
import ContractCard from "@/components/ContractCard.vue";
import ContractRenewalButton from "@/components/ContractRenewalButton.vue";
import SkeletonLoader from "@/components/SkeletonLoader.vue";

const router = useRouter();
const kitStore = useKitStore();

const savedViewMode = localStorage.getItem("contractViewMode") as
  | "table"
  | "card"
  | null;

const loading = ref(false);
const contracts = ref<any[]>([]);
const searchQuery = ref("");
const customerFilter = ref<number | null>(null);
const statusFilter = ref("");
const billingStatusFilter = ref("");
const currentPage = ref(1);
const pageSize = ref(12); // 默认每页12条
const total = ref(0);
const noMore = ref(false);
const viewMode = ref<"table" | "card">(savedViewMode || "table");

const disabled = computed(() => loading.value || noMore.value);
const hasFilters = computed(() =>
  Boolean(searchQuery.value || customerFilter.value || statusFilter.value || billingStatusFilter.value),
);

watch(() => kitStore.currentKitId, () => {
  currentPage.value = 1;
  contracts.value = [];
  noMore.value = false;
  fetchContracts(false);
});

let searchTimeout: NodeJS.Timeout | null = null;

const viewOptions = [
  { label: "表格", value: "table" },
  { label: "卡片", value: "card" },
];

const contractStatusOptions = [
  { label: "全部", value: "" },
  { label: "草稿", value: "draft" },
  { label: "履约中", value: "active" },
  { label: "待生效", value: "pending" },
  { label: "已到期", value: "expired" },
  { label: "日期待核对", value: "conflict" },
  { label: "已完成", value: "completed" },
  { label: "已取消", value: "cancelled" },
  { label: "已到期-不续签", value: "expired_non_renewed" },
];

const billingStatusOptions = [
  { label: "全部", value: "" },
  { label: "待开票", value: "pending_invoice" },
  { label: "待收款", value: "pending_payment" },
  { label: "剩余待开票", value: "partial_invoice" },
  { label: "已完成", value: "completed" },
];

const handleViewModeChange = (mode: "table" | "card") => {
  viewMode.value = mode;
  localStorage.setItem("contractViewMode", mode);
  handleFilter(); // 切换视图时重置并刷新
};


// 格式化货币
const currency = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatCurrency = (amount: number) => currency.format(amount || 0);

const getInvoicePercent = (invoicedAmount: number, totalAmount: number) => {
  if (!totalAmount || totalAmount === 0) return "0";
  return (((invoicedAmount || 0) / totalAmount) * 100).toFixed(0);
};

const getPaymentPercent = (paidAmount: number, totalAmount: number) => {
  if (!totalAmount || totalAmount === 0) return "0";
  return (((paidAmount || 0) / totalAmount) * 100).toFixed(0);
};

// 获取行样式类
const getRowClassName = ({ row }: { row: any }) => {
  if (row.billingStatus === "pending_payment") {
    return "row-pending-payment";
  }
  if (row.billingStatus === "pending_invoice") {
    return "row-pending-invoice";
  }
  return "";
};

// 处理客户筛选变化
const handleCustomerFilter = (customerId: number | null) => {
  customerFilter.value = customerId;
  currentPage.value = 1;
  fetchContracts();
};

// 搜索处理（防抖）
const handleSearch = () => {
  if (searchTimeout) {
    clearTimeout(searchTimeout);
  }
  searchTimeout = setTimeout(() => {
    currentPage.value = 1;
    fetchContracts();
  }, 500);
};

// 获取合同列表
const fetchContracts = async (append = false) => {
  try {
    if (!append) {
      currentPage.value = 1;
      contracts.value = [];
      noMore.value = false;
    }

    loading.value = true;
    const response = await contractApi.getContracts({
      page: currentPage.value,
      limit: pageSize.value,
      customerId: customerFilter.value || undefined,
      status: statusFilter.value,
      billingStatus: billingStatusFilter.value,
      search: searchQuery.value || undefined,
    });

    if (response.success && response.data) {
      const newItems = response.data.items || [];
      const totalCount = response.data.total;

      if (append) {
        contracts.value = sortContractsByPriority([
          ...contracts.value,
          ...newItems,
        ]);
      } else {
        contracts.value = sortContractsByPriority(newItems);
      }

      total.value = totalCount;
      if (
        contracts.value.length >= totalCount ||
        newItems.length < pageSize.value
      ) {
        noMore.value = true;
      }
    }
  } catch (error) {
    console.error("Failed to fetch contracts:", error);
    noMore.value = true; // 出错时停止无限滚动，防止无限重试
  } finally {
    loading.value = false;
  }
};

const loadMore = () => {
  if (disabled.value) return;
  currentPage.value++;
  fetchContracts(true);
};

const sortContractsByPriority = (contracts: any[]) => {
  return contracts.sort((a, b) => {
    const priorityA = getContractPriority(a);
    const priorityB = getContractPriority(b);
    return priorityB - priorityA;
  });
};

const getContractPriority = (contract: any) => {
  if (contract.billingStatus === "pending_payment") return 3;
  if (contract.billingStatus === "pending_invoice") return 2;
  return 1;
};

// 筛选处理
const handleFilter = () => {
  fetchContracts(false);
};

const resetFilters = () => {
  if (searchTimeout) clearTimeout(searchTimeout);
  searchQuery.value = "";
  customerFilter.value = null;
  statusFilter.value = "";
  billingStatusFilter.value = "";
  handleFilter();
};

// 查看合同
const viewContract = (id: number) => {
  router.push(`/contracts/${id}`);
};

// 编辑合同
const editContract = (id: number) => {
  router.push(`/contracts/${id}/edit`);
};

// 去开票
const goToInvoice = (contractId: number) => {
  router.push(`/invoices/create?contractId=${contractId}`);
};

// 去收款
const goToPayment = (contractId: number) => {
  // 先跳转到合同详情页的发票列表，用户可以选择对应发票进行收款
  router.push({ path: `/contracts/${contractId}`, hash: "#payments" });
};

// 删除合同
const deleteContract = async (id: number) => {
  try {
    await ElMessageBox.confirm("确定要删除这个合同吗？", "提示", {
      confirmButtonText: "确定",
      cancelButtonText: "取消",
      type: "warning",
    });

    const response = await contractApi.deleteContract(id);
    if (response.success) {
      ElMessage.success("删除成功");
      fetchContracts();
    }
  } catch (error) {
    if (error !== "cancel") {
      console.error("Failed to delete contract:", error);
    }
  }
};

// 组件挂载时获取数据
onMounted(() => {
  fetchContracts();
});
</script>

<style scoped>
.table-toolbar, .table-search { display:flex; flex-wrap:wrap; gap:12px; align-items:center; }
.table-toolbar { margin-bottom:18px; justify-content:space-between; }
.table-search > * { max-width:100%; }
.table-search .el-button { margin:0; }
.table-infinite-container { overflow:auto; max-height:max(360px, calc(100vh - 330px)); }
.load-more-status { text-align:center; color:var(--color-text-secondary); font-size:13px; }
.el-table :deep(.cell) { overflow-wrap:anywhere; word-break:normal; padding:0 8px; font-variant-numeric:tabular-nums; }
.contract-title { color: var(--color-primary); font-weight: 600; text-decoration: none; }
.contract-title:hover { text-decoration: underline; }
.el-table progress { display: block; margin: 6px 0 0 auto; width: 88px; max-width: 100%; height: 6px; accent-color: var(--color-primary); }
.view-switcher { flex-shrink: 0; }
small { display:block; color:var(--color-text-secondary); font-size:12px; }
.page-subtitle { color:var(--color-text-secondary); font-size:14px; margin:6px 0 0; }
.table-toolbar, .table-infinite-container { background: var(--color-bg-container); border: 1px solid var(--color-border-base); border-radius: 14px; padding:16px; }
.table-search .el-select { width:140px; }
.contracts-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(320px,100%),1fr)); gap:16px; max-height:max(440px,calc(100vh - 295px)); overflow:auto; }
.action-group { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
.action-group :deep(.el-button) { margin:0; padding:3px; }
.card-empty-state { text-align:center; grid-column:1/-1; padding:36px; }
.empty-text { margin-bottom:14px; }
.el-table strong { color:var(--color-text-primary); }
.el-table .due { color:var(--el-color-warning-dark-2); }
</style>
