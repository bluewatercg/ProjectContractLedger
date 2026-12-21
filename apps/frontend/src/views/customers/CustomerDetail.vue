<template>
  <div class="page-container" v-loading="loading">
    <template v-if="customer">
      <div class="page-header">
        <div>
          <h2 class="page-title">{{ customer.name }} <el-tag :type="cooperation(customer).type">{{ cooperation(customer).label }}</el-tag></h2>
          <p>联系人：{{ customer.contact_person || '-' }}　{{ customer.phone }}　{{ customer.email }}</p>
        </div>
        <div class="actions">
          <el-button text @click="goBack">返回</el-button>
          <el-button @click="editCustomer">编辑客户</el-button>
          <el-button type="primary" :icon="Plus" @click="createContract">新建合同</el-button>
        </div>
      </div>
      <div class="metrics">
        <div>累计签约<strong>¥{{ formatCurrency(contractHistoryStats.totalAmount) }}</strong>共 {{ contractHistoryStats.total }} 份合同</div>
        <div>履约中<strong>{{ contractHistoryStats.activeCount }} 份</strong></div>
        <div>续签链<strong>{{ contractHistoryStats.chainCount }} 条</strong>一次性合同 {{ contractHistoryStats.standaloneCount }} 份</div>
        <div>最近合同到期日<strong>{{ customer.nearest_contract_end_date ? formatDateOnly(customer.nearest_contract_end_date) : '-' }}</strong>{{ contractHistoryStats.nearestContract }}</div>
      </div>
      <el-tabs class="profile">
        <el-tab-pane label="合同历史">
        <CustomerContractGroups
          :customer="customer"
          :contract-chains="customer.contractChains || []"
          :standalone-contracts="customer.standaloneContracts || []"
          @view="viewContract"
          @edit="editContract"
          @invoice="goToInvoice"
          @payment="goToPayment"
          @delete="deleteContract"
        />
        </el-tab-pane>
        <el-tab-pane label="客户资料">
      <el-descriptions v-if="customer" :column="2">
        <el-descriptions-item label="客户名称">{{ customer.name }}</el-descriptions-item>
        <el-descriptions-item label="联系人">{{ customer.contact_person || '-' }}</el-descriptions-item>
        <el-descriptions-item label="电话">{{ customer.phone || '-' }}</el-descriptions-item>
        <el-descriptions-item label="邮箱">{{ customer.email || '-' }}</el-descriptions-item>
        <el-descriptions-item label="地址" :span="2">{{ customer.address || '-' }}</el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag :type="cooperation(customer).type">
            {{ cooperation(customer).label }}
          </el-tag>
          <span v-if="customer.last_contract_end_date" class="status-detail">
            最后合同到期日：{{ formatDateOnly(customer.last_contract_end_date) }}
          </span>
        </el-descriptions-item>
        <el-descriptions-item label="创建时间">{{ formatDate(customer.created_at) }}</el-descriptions-item>
        <el-descriptions-item label="备注" :span="2">{{ customer.notes || '-' }}</el-descriptions-item>
      </el-descriptions>

        </el-tab-pane>
        <el-tab-pane label="开票信息">
          <el-descriptions :column="1">
        <el-descriptions-item label="税号">{{ customer.tax_number || '-' }}</el-descriptions-item>
        <el-descriptions-item label="银行账户">{{ customer.bank_account || '-' }}</el-descriptions-item>
        <el-descriptions-item label="开户银行">{{ customer.bank_name || '-' }}</el-descriptions-item>
          </el-descriptions>
        </el-tab-pane>
      </el-tabs>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus } from '@element-plus/icons-vue'
import { customerApi, contractApi } from '@/api'
import type { Customer } from '@/api/types'
import { cooperation } from './cooperation'
import CustomerContractGroups from '@/components/CustomerContractGroups.vue'
import { contractLabel } from '@/views/contracts/labels'

const router = useRouter()
const route = useRoute()

// 状态
const loading = ref(false)
const customer = ref<Customer>()

// 计算属性
const customerId = computed(() => Number(route.params.id))

const allContracts = computed(() => customer.value?.contracts || [])

const contractHistoryStats = computed(() => {
  const contracts = allContracts.value
  const totalAmount = contracts.reduce((sum, contract) => {
    return sum + Number(contract.total_amount || 0)
  }, 0)
  const activeCount = customer.value?.active_contract_count ?? 0
  const number = customer.value?.nearest_contract_number
  const nearest = number && contracts.find(contract =>
    contract.contract_number === number && contract.customer_id === customer.value?.id &&
    contract.kit_id === customer.value?.kit_id
  )

  return {
    total: contracts.length,
    chainCount: customer.value?.contractChains?.length || 0,
    standaloneCount: customer.value?.standaloneContracts?.length || 0,
    activeCount,
    totalAmount,
    nearestContract: nearest ? contractLabel(nearest) : number
  }
})

// 格式化日期
const formatDate = (dateString: string) => {
  return new Date(dateString).toLocaleString('zh-CN')
}

const formatDateOnly = (dateString: string) => {
  return new Date(dateString).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })
}

const formatCurrency = (amount: number) => {
  return new Intl.NumberFormat('zh-CN').format(Number(amount || 0))
}

// 获取客户详情
const fetchCustomer = async () => {
  try {
    loading.value = true
    const response = await customerApi.getCustomerById(customerId.value)
    
    if (response.success && response.data) {
      customer.value = response.data
    }
  } catch (error: any) {
    console.error('Failed to fetch customer:', error)
    if (error?.message?.includes('客户不存在')) {
      customer.value = undefined
      ElMessage.warning('当前套账下不存在该客户，已返回客户列表')
      router.replace('/customers')
      return
    }
    ElMessage.error('获取客户信息失败')
  } finally {
    loading.value = false
  }
}

// 编辑客户
const editCustomer = () => {
  router.push(`/customers/${customerId.value}/edit`)
}

// 返回上一页
const goBack = () => {
  router.go(-1)
}

// 新建合同
const createContract = () => {
  router.push(`/contracts/create?customerId=${customerId.value}`)
}

// 查看合同
const viewContract = (id: number) => {
  router.push(`/contracts/${id}`)
}

// 编辑合同
const editContract = (id: number) => {
  router.push(`/contracts/${id}/edit`)
}

// 去开票
const goToInvoice = (contractId: number) => {
  router.push(`/invoices/create?contractId=${contractId}`)
}

// 去收款
const goToPayment = (contractId: number) => {
  router.push(`/contracts/${contractId}`)
}

// 删除合同
const deleteContract = async (id: number) => {
  try {
    await ElMessageBox.confirm('确定要删除这个合同吗？', '提示', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning'
    })
    
    const response = await contractApi.deleteContract(id)
    if (response.success) {
      ElMessage.success('删除成功')
      fetchCustomer() // 重新获取客户信息以更新合同列表
    }
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to delete contract:', error)
      ElMessage.error('删除合同失败')
    }
  }
}

// 组件挂载时获取数据
onMounted(() => {
  fetchCustomer()
})
</script>

<style scoped>
.metrics { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(205px,100%),1fr)); gap:16px; margin-bottom:20px; }
.metrics > div { background: var(--color-bg-container); border: 1px solid var(--color-border-base); border-radius: 14px; padding:18px 20px; color:var(--color-text-secondary); font-size:14px; overflow-wrap:anywhere; }
.metrics strong { display:block; margin:8px 0; font-size:22px; color:var(--color-text-primary); font-variant-numeric:tabular-nums; }
.profile { background: var(--color-bg-container); border: 1px solid var(--color-border-base); border-radius: 14px; padding:10px 22px 22px; }
.page-header, .actions { display:flex; gap:10px; flex-wrap:wrap; }
.actions .el-button { margin:0; }
.page-header > div { min-width:0; overflow-wrap:anywhere; }
.page-header p { color:var(--color-text-secondary); margin:8px 0 0; }
.profile :deep(table) { table-layout:fixed; overflow-wrap:anywhere; }
</style>
