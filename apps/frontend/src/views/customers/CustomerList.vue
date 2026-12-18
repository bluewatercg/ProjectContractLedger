<template>
  <div class="page-container">
    <div class="page-header">
      <h2 class="page-title">客户管理</h2>
      <el-button type="primary" @click="$router.push('/customers/create')">
        <el-icon><Plus /></el-icon>
        新建客户
      </el-button>
    </div>
    
    <div class="metrics">
      <div>{{ statusFilter || searchQuery ? '匹配客户' : '客户总数' }}<strong>{{ total }} 家</strong></div>
      <div v-for="key in (['active', 'pending', 'expired'] as const)" :key="key">
        {{ cooperationOptions[key].label }}
        <strong>{{ customers.filter(c => c.cooperation_status === key).length }} 家</strong>
        <small v-if="customers.length < total">仅统计已加载客户</small>
      </div>
    </div>
    <div class="directory">
      <div class="table-toolbar">
        <div class="table-search">
          <el-input
            v-model="searchQuery"
            placeholder="搜索客户名称、联系人或电话"
            style="width: 300px"
            @input="handleSearch"
          >
            <template #prefix>
              <el-icon><Search /></el-icon>
            </template>
          </el-input>
          <el-select v-model="statusFilter" placeholder="全部合作状态" style="width: 165px" @change="handleFilter">
            <el-option label="全部合作状态" value="" />
            <el-option
              v-for="(option, value) in cooperationOptions"
              :key="value"
              :label="option.label"
              :value="value"
            />
          </el-select>
          <el-button type="primary" @click="handleFilter">查询</el-button>
          <el-button @click="statusFilter = ''; searchQuery = ''; handleFilter()">重置</el-button>
        </div>
      </div>
      
      <SkeletonLoader v-if="loading && currentPage === 1" type="table" :rows="10" :columns="7" />
      <div v-else class="table-infinite-container" v-infinite-scroll="loadMore" :infinite-scroll-disabled="disabled">
        <el-table
          :data="customers"
          style="width: 100%"
      >
        <el-table-column label="客户名称" min-width="185">
          <template #default="{ row }">
            <div class="customer-name"><i>{{ row.name?.[0] }}</i>{{ row.name }}</div>
            <small>{{ row.email }}</small>
          </template>
        </el-table-column>
        <el-table-column prop="contact_person" label="联系人" min-width="85" />
        <el-table-column prop="phone" label="联系电话" min-width="120" />
        <el-table-column prop="cooperation_status" label="合作状态" width="140">
          <template #default="{ row }">
            <el-tooltip :content="cooperation(row).hint" placement="top">
              <el-tag :type="cooperation(row).type">
                {{ cooperation(row).label }}
              </el-tag>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column label="履约中合同" width="100">
          <template #default="{ row }">{{ row.active_contract_count == null ? '-' : `${row.active_contract_count} 份` }}</template>
        </el-table-column>
        <el-table-column label="最近到期日" width="135">
          <template #default="{ row }">{{ row.nearest_contract_end_date ? formatDate(row.nearest_contract_end_date) : '-' }}</template>
        </el-table-column>
        <el-table-column label="操作" fixed="right" width="155">
          <template #default="{ row }">
            <el-button link size="small" @click="viewCustomer(row.id)">查看</el-button>
            <el-button link size="small" type="primary" @click="editCustomer(row.id)">编辑</el-button>
            <el-button link size="small" type="danger" @click="deleteCustomer(row.id)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      </div>
      
      <div class="load-more-status" v-if="customers.length > 0">
        <p v-if="loading">加载中...</p>
        <p v-if="noMore">没有更多数据了</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { customerApi } from '@/api'
import { useKitStore } from '@/stores/kit'
import type { Customer } from '@/api/types'
import { cooperation, cooperationOptions } from './cooperation'
import SkeletonLoader from '@/components/SkeletonLoader.vue'

const router = useRouter()
const kitStore = useKitStore()

// 状态
const loading = ref(false)
const customers = ref<Customer[]>([])
const searchQuery = ref('')
const statusFilter = ref('')
const currentPage = ref(1)
const pageSize = ref(20)
const total = ref(0)
const noMore = ref(false)

const disabled = computed(() => loading.value || noMore.value)

watch(() => kitStore.currentKitId, () => {
  currentPage.value = 1
  customers.value = []
  noMore.value = false
  fetchCustomers(false)
})


// 格式化日期
const formatDate = (dateString: string) => {
  return new Date(dateString).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })
}

// 获取客户列表
const fetchCustomers = async (append = false) => {
  try {
    if (!append) {
      currentPage.value = 1
      customers.value = []
      noMore.value = false
    }

    loading.value = true
    const response = await customerApi.getCustomers({
      page: currentPage.value,
      limit: pageSize.value,
      search: searchQuery.value,
      status: statusFilter.value,
    })

    if (response.success && response.data) {
      const newItems = response.data.items || []
      const totalCount = response.data.total

      if (append) {
        customers.value = [...customers.value, ...newItems]
      } else {
        customers.value = newItems
      }

      total.value = totalCount
      if (customers.value.length >= totalCount || newItems.length < pageSize.value) {
        noMore.value = true
      }
    }
  } catch (error) {
    console.error('Failed to fetch customers:', error)
    noMore.value = true // 出错时停止无限滚动，防止无限重试
  } finally {
    loading.value = false
  }
}

// 搜索处理
const handleSearch = () => {
  fetchCustomers(false)
}

// 筛选处理
const handleFilter = () => {
  fetchCustomers(false)
}

// 无限滚动加载更多
const loadMore = () => {
  if (disabled.value) return
  currentPage.value++
  fetchCustomers(true)
}

// 查看客户
const viewCustomer = (id: number) => {
  router.push(`/customers/${id}`)
}

// 编辑客户
const editCustomer = (id: number) => {
  router.push(`/customers/${id}/edit`)
}

// 删除客户
const deleteCustomer = async (id: number) => {
  try {
    await ElMessageBox.confirm('确定要删除这个客户吗？', '提示', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning'
    })
    
    const response = await customerApi.deleteCustomer(id)
    if (response.success) {
      ElMessage.success('删除成功')
      fetchCustomers()
    }
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to delete customer:', error)
    }
  }
}

// 组件挂载时获取数据
onMounted(() => {
  fetchCustomers()
})
</script>

<style scoped>
.metrics { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(205px,100%),1fr)); gap:16px; margin-bottom:20px; }
.metrics > div { background: var(--color-bg-container); border: 1px solid var(--color-border-base); border-radius: 14px; padding:18px 20px; color:var(--color-text-secondary); font-size:14px; overflow-wrap:anywhere; }
.metrics strong { display:block; margin:8px 0; font-size:22px; color:var(--color-text-primary); font-variant-numeric:tabular-nums; }
.table-toolbar, .table-search { display:flex; flex-wrap:wrap; gap:12px; align-items:center; }
.table-toolbar { margin-bottom:18px; justify-content:space-between; }
.table-search > * { max-width:100%; }
.table-search .el-button { margin:0; }
.table-infinite-container { overflow:auto; max-height:max(360px, calc(100vh - 330px)); }
.load-more-status { text-align:center; color:var(--color-text-secondary); font-size:13px; }
.el-table :deep(.cell) { overflow-wrap:anywhere; word-break:normal; padding:0 8px; font-variant-numeric:tabular-nums; }
small { display:block; color:var(--color-text-secondary); font-size:12px; }
.directory { background: var(--color-bg-container); border: 1px solid var(--color-border-base); border-radius: 14px; padding:18px; }
.customer-name { display:flex; gap:10px; align-items:center; color:var(--color-text-primary); font-weight:600; }
.customer-name i { flex:none; background:var(--el-color-primary-light-9); color:var(--color-primary); width:34px; line-height:34px; border-radius:10px; font-style:normal; text-align:center; }
</style>
