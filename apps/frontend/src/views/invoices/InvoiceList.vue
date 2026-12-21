<template>
  <div class="page-container">
    <div class="page-header">
      <h2 class="page-title">发票管理</h2>
      <el-button type="primary" @click="$router.push('/invoices/create')">
        <el-icon><Plus /></el-icon>
        新建发票
      </el-button>
    </div>

    <div class="invoice-sheet">
      <div class="invoice-toolbar">
        <div class="invoice-search">
          <ContractSelect
            v-model="contractFilter"
            placeholder="选择合同筛选（支持搜索）"
            width="min(260px, 100%)"
            @change="handleContractFilter"
          />
          <el-radio-group v-model="statusFilter" aria-label="发票状态" @change="handleFilter">
            <el-radio-button v-for="status in ['', 'draft', 'sent', 'paid', 'overdue', 'cancelled', 'bad_debt']" :key="status" :value="status">
              {{ status === 'paid' ? '已结清' : status ? getStatusText(status) : '全部' }}
            </el-radio-button>
          </el-radio-group>
          <span>共 {{ total }} 张</span>
        </div>
      </div>

      <SkeletonLoader
        v-if="loading && currentPage === 1"
        type="table"
        :rows="10"
        :columns="8"
      />
      <div
        v-else
        class="table-infinite-container"
        v-infinite-scroll="loadMore"
        :infinite-scroll-disabled="disabled"
      >
        <el-table :data="invoices" style="width: 100%">
          <el-table-column label="发票编号" min-width="130">
            <template #default="{ row }"><router-link :to="`/invoices/${row.id}`">{{ row.invoice_number }}</router-link></template>
          </el-table-column>
          <el-table-column label="合同 / 客户" min-width="185">
            <template #default="{ row }">
              <template v-if="matchesRecord(row.contract, row.contract_id, kitStore.currentKitId)">
                <span class="contract-title" :title="row.contract?.title">{{ contractLabel(row.contract) }}</span>
                <div class="customer">{{ customerName(row.contract) || '—' }}</div>
              </template>
              <span v-else>合同信息不可用</span>
            </template>
          </el-table-column>
          <el-table-column label="票面金额" min-width="150" align="right">
            <template #default="{ row }">¥{{ formatCurrency(row.total_amount) }}</template>
          </el-table-column>
          <el-table-column prop="issue_date" label="开票日期" width="120" />
          <el-table-column prop="due_date" label="收款到期日" width="120" />
          <el-table-column prop="status" label="状态" width="100">
            <template #default="{ row }">
              <el-tag :type="getStatusType(row.status)">
                {{ row.status === 'paid' ? '已结清' : getStatusText(row.status) }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="202" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="viewInvoice(row.id)"
                >查看</el-button
              >
              <el-button
                v-if="row.status !== 'cancelled'"
                link
                type="primary"
                @click="editInvoice(row.id)"
                >编辑</el-button
              >
              <el-button
                v-if="row.status !== 'cancelled'"
                link
                type="warning"
                :disabled="!canVoidInvoice(row) || voidLoading"
                :loading="voidLoading"
                :title="!canVoidInvoice(row) ? getVoidDisabledReason(row) : ''"
                @click="handleVoidInvoice(row)"
              >
                作废
              </el-button>
              <el-button
                v-if="row.status !== 'cancelled'"
                link
                type="danger"
                @click="deleteInvoice(row.id)"
                >删除</el-button
              >
            </template>
          </el-table-column>
        </el-table>
      </div>

      <div class="load-more-status" v-if="invoices.length > 0">
        <p v-if="loading">加载中...</p>
        <p v-if="noMore">没有更多数据了</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from "vue";
import { useRouter, useRoute } from "vue-router";
import { type TagProps, ElMessage, ElMessageBox } from "element-plus";
import { invoiceApi } from "@/api";
import { useKitStore } from "@/stores/kit";
import type { Invoice } from "@/api/types";
import { contractLabel, customerName, matchesRecord } from "@/views/contracts/labels";
import ContractSelect from "@/components/ContractSelect.vue";
import SkeletonLoader from "@/components/SkeletonLoader.vue";

const router = useRouter();
const route = useRoute();
const kitStore = useKitStore();

// 状态
const loading = ref(false);
const invoices = ref<Invoice[]>([]);
const contractFilter = ref<number | null>(null);
const statusFilter = ref("");
const currentPage = ref(1);
const pageSize = ref(20);
const total = ref(0);
const noMore = ref(false);

const disabled = computed(() => loading.value || noMore.value);

watch(() => kitStore.currentKitId, () => {
  fetchInvoices(false);
});

// 格式化货币
const currency = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatCurrency = (amount: number) => currency.format(amount);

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

// 获取发票列表
const fetchInvoices = async (append = false) => {
  try {
    if (!append) {
      currentPage.value = 1;
      invoices.value = [];
      noMore.value = false;
    }

    loading.value = true;
    const response = await invoiceApi.getInvoices({
      page: currentPage.value,
      limit: pageSize.value,
      contractId: contractFilter.value || undefined,
      status: statusFilter.value,
    });

    if (response.success && response.data) {
      const newItems = response.data.items || [];
      const totalCount = response.data.total;

      if (append) {
        invoices.value = [...invoices.value, ...newItems];
      } else {
        invoices.value = newItems;
      }

      total.value = totalCount;
      if (
        invoices.value.length >= totalCount ||
        newItems.length < pageSize.value
      ) {
        noMore.value = true;
      }
    }
  } catch (error) {
    console.error("Failed to fetch invoices:", error);
    noMore.value = true; // 出错时停止无限滚动，防止无限重试
  } finally {
    loading.value = false;
  }
};

// 合同筛选处理
const handleContractFilter = (contractId: number | null) => {
  contractFilter.value = contractId;
  fetchInvoices(false);
};

// 筛选处理
const handleFilter = () => {
  fetchInvoices(false);
};

// 无限滚动加载更多
const loadMore = () => {
  if (disabled.value) return;
  currentPage.value++;
  fetchInvoices(true);
};

// 编辑发票
const editInvoice = (id: number) => {
  router.push(`/invoices/${id}/edit`);
};

const viewInvoice = (id: number) => router.push(`/invoices/${id}`);

// 判断是否可以作废发票（只检查 pending/completed 支付，failed 不阻止）
const canVoidInvoice = (invoice: Invoice): boolean => {
  // 已作废、已支付、坏账状态禁用
  if (["cancelled", "paid", "bad_debt"].includes(invoice.status)) return false;
  // 有坏账金额禁用
  if (invoice.bad_debt_amount && Number(invoice.bad_debt_amount) > 0)
    return false;
  // 只检查 pending/completed 支付记录
  const activePayments =
    invoice.payments?.filter((p) =>
      ["pending", "completed"].includes(p.status || "")
    ) || [];
  if (activePayments.length > 0) return false;
  return true;
};
// 获取作废按钮禁用原因（只检查 pending/completed 支付）
const getVoidDisabledReason = (invoice: Invoice): string => {
  if (invoice.status === "cancelled") return "发票已作废";
  if (invoice.status === "paid") return "发票已支付";
  if (invoice.status === "bad_debt") return "发票已标记坏账";
  if (invoice.bad_debt_amount && Number(invoice.bad_debt_amount) > 0)
    return "存在坏账金额";
  // 只检查 pending/completed 支付记录
  const activePayments =
    invoice.payments?.filter((p) =>
      ["pending", "completed"].includes(p.status || "")
    ) || [];
  if (activePayments.length > 0) return "存在收款记录";
  return "";
};

// 处理作废发票
const voidLoading = ref(false);

const handleVoidInvoice = async (invoice: Invoice) => {
  if (!canVoidInvoice(invoice) || voidLoading.value) return;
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

    const response = await invoiceApi.voidInvoice(invoice.id, reason.trim());
    if (response.success) {
      ElMessage.success("发票已作废");
      await fetchInvoices();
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

const deleteInvoice = async (id: number) => {
  try {
    await ElMessageBox.confirm("确定删除该发票吗？", "删除发票", {
      type: "warning",
    });
    const response = await invoiceApi.deleteInvoice(id);
    if (response.success) {
      ElMessage.success("删除成功");
      fetchInvoices();
    }
  } catch (error) {
    if (error !== "cancel") {
      console.error("Failed to delete invoice:", error);
    }
  }
};

// 初始化URL参数
const initFromUrlParams = () => {
  // 从URL查询参数初始化筛选条件（用于从Dashboard跳转）
  const { status, contractId } = route.query;

  if (status && typeof status === "string") {
    statusFilter.value = status;
  }

  if (contractId) {
    const id = parseInt(contractId as string, 10);
    if (!isNaN(id)) {
      contractFilter.value = id;
    }
  }
};

// 组件挂载时获取数据
onMounted(() => {
  // 先初始化URL参数，再获取数据
  initFromUrlParams();
  fetchInvoices();
});
</script>

<style scoped>
.invoice-sheet { border: 1px solid var(--color-border-base); border-radius: 14px; background: var(--color-bg-container); min-width: 0; overflow-wrap: anywhere; overflow: hidden; }
.invoice-search { display: flex; align-items: center; flex-wrap: wrap; gap: 14px; padding: 18px 22px; color: var(--color-text-secondary); }
.invoice-search > span { margin-left: auto; }
.invoice-search :deep(.el-radio-button__inner) { padding-inline: 12px; }
.invoice-sheet :deep(.cell) { white-space: normal; overflow-wrap: anywhere; padding: 0 10px; }
.invoice-sheet a { color: var(--color-primary); font-weight: 600; }
.customer { margin-top: 4px; font-size: 12px; color: var(--color-text-secondary); }
.table-infinite-container {
  overflow-y: auto;
  max-height: max(320px, calc(100vh - 280px));
}

.load-more-status {
  text-align: center;
  padding: 20px 0;
  color: #909399;
  font-size: 14px;
}
</style>
