<template>
  <div class="subscription-page subscription-list-container">
    <header class="subscription-page-header">
      <div class="subscription-heading">
        <h2 class="subscription-title">订阅台账 <span class="ledger-count">{{ store.pagination.total }} 项</span></h2>
        <p class="subscription-subtitle">集中管理订阅事项、负责人和续费提醒。</p>
      </div>
      <el-button type="primary" @click="showCreateDialog">新增订阅</el-button>
    </header>

    <section class="subscription-panel" aria-label="订阅列表">
      <el-form :model="searchForm" class="subscription-toolbar ledger-filters" label-position="top" @submit.prevent="handleSearch">
        <el-form-item label="搜索事项" class="ledger-search">
          <el-input v-model="searchForm.search" placeholder="事项名称 / 主体 / 备注" clearable />
        </el-form-item>
        <el-form-item label="启用状态" class="ledger-status">
          <el-select v-model="searchForm.status" placeholder="全部状态" clearable>
            <el-option label="启用" value="active" />
            <el-option label="停用" value="inactive" />
          </el-select>
        </el-form-item>
        <el-form-item class="ledger-filter-actions">
          <el-button type="primary" native-type="submit">搜索</el-button>
          <el-button @click="resetSearch">重置</el-button>
        </el-form-item>
      </el-form>

      <el-table :data="store.subscriptions" v-loading="store.loading" class="subscription-table" style="width: 100%" row-key="id">
        <el-table-column type="expand" width="44">
          <template #default="{ row }">
            <div class="ledger-notes"><strong>备注</strong><p>{{ row.notes || '暂无备注' }}</p></div>
          </template>
        </el-table-column>
        <el-table-column label="事项 / 类型" min-width="180">
          <template #default="{ row }">
            <router-link :to="`/subscriptions/${row.id}`" class="ledger-name">{{ row.name }}</router-link>
            <div class="ledger-secondary">{{ row.type?.name || '未分类' }}</div>
          </template>
        </el-table-column>
        <el-table-column label="所属主体 / 服务商" min-width="145">
          <template #default="{ row }">
            <div class="ledger-cell-text">{{ row.subject || '—' }}</div>
            <div class="ledger-secondary">服务商：{{ row.provider || '—' }}</div>
          </template>
        </el-table-column>
        <el-table-column label="负责人" min-width="120">
          <template #default="{ row }">
            <div class="ledger-cell-text">{{ row.owner_name || '—' }}</div>
            <div class="ledger-secondary">其他：{{ row.cc_names || '—' }}</div>
          </template>
        </el-table-column>
        <el-table-column label="到期日 / 提醒日" width="148">
          <template #default="{ row }">
            <div class="subscription-number">{{ row.current_expiry_date?.slice(0, 10) || '—' }}</div>
            <div class="ledger-secondary subscription-number">提醒：{{ row.next_reminder_start_date?.slice(0, 10) || '—' }}</div>
          </template>
        </el-table-column>
        <el-table-column label="费用（元）" width="118" align="right">
          <template #default="{ row }"><span class="subscription-number">{{ row.fee == null ? '—' : Number(row.fee).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }}</span></template>
        </el-table-column>
        <el-table-column label="状态" width="88">
          <template #default="{ row }">
            <el-tag :type="row.status === 'active' ? 'success' : 'info'" size="small">{{ row.status === 'active' ? '已启用' : '已停用' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="160" fixed="right">
          <template #default="{ row }">
            <div class="ledger-row-actions">
              <el-button link type="primary" @click="viewDetail(row)">查看</el-button>
              <el-button link type="primary" @click="showEditDialog(row)">编辑</el-button>
              <el-popconfirm :title="`确定要${row.status === 'active' ? '停用' : '恢复启用'}此项吗？`" @confirm="toggleStatus(row)">
                <template #reference>
                  <el-button link :type="row.status === 'active' ? 'warning' : 'success'">{{ row.status === 'active' ? '停用' : '启用' }}</el-button>
                </template>
              </el-popconfirm>
            </div>
          </template>
        </el-table-column>
        <template #empty><el-empty description="暂无订阅事项，可调整筛选条件或新增订阅" :image-size="72" /></template>
      </el-table>

      <div class="ledger-pagination">
        <el-pagination
          v-model:current-page="store.pagination.page"
          v-model:page-size="store.pagination.limit"
          :total="store.pagination.total"
          :page-sizes="[20, 50, 100]"
          layout="total, sizes, prev, pager, next, jumper"
          @size-change="handleSizeChange"
          @current-change="handleCurrentChange"
        />
      </div>
    </section>

    <el-dialog 
      class="subscription-dialog"
      :title="isEditing ? '编辑订阅' : '新增订阅'" 
      v-model="dialogVisible" 
      width="min(700px, calc(100vw - 32px))"
      destroy-on-close
    >
      <el-form 
        :model="form" 
        :rules="rules" 
        ref="formRef"
        label-position="top"
        class="ledger-edit-form"
        :disabled="formSubmitting"
      >
        <el-form-item label="事项名称" prop="name">
          <el-input v-model="form.name" placeholder="请输入事项名称" />
        </el-form-item>
        <el-form-item label="事项类型" prop="type_id">
          <el-select v-model="form.type_id" placeholder="请选择事项类型" style="width: 100%">
            <el-option 
              v-for="type in store.subscriptionTypes" 
              :key="type.id" 
              :label="type.name" 
              :value="type.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="订阅起始日期">
          <el-date-picker v-model="form.start_date" value-format="YYYY-MM-DD" type="date" style="width: 100%" />
        </el-form-item>
        <el-form-item label="所属主体" prop="subject">
          <el-input v-model="form.subject" placeholder="请输入所属主体" />
        </el-form-item>
        <el-form-item label="服务商">
          <el-input v-model="form.provider" placeholder="请输入服务商" />
        </el-form-item>
        <el-form-item label="当前到期日">
          <el-date-picker v-model="form.current_expiry_date" value-format="YYYY-MM-DD" type="date" style="width: 100%" />
        </el-form-item>
        <el-form-item label="续费周期">
          <el-input-number v-model="form.renewal_period_value" aria-label="续费周期数值" :min="1" style="width: 48%" />
          <el-select v-model="form.renewal_period_unit" aria-label="续费周期单位" style="width: 48%; margin-left: 4%">
            <el-option label="天" value="day" />
            <el-option label="月" value="month" />
            <el-option label="年" value="year" />
          </el-select>
        </el-form-item>
        <el-form-item label="提醒开始日">
          <el-date-picker v-model="form.next_reminder_start_date" value-format="YYYY-MM-DD" type="date" style="width: 100%" />
        </el-form-item>
        <el-form-item label="提前提醒天数">
          <el-input-number v-model="form.remind_days_before" :min="0" style="width: 100%" />
        </el-form-item>
        <el-form-item label="主负责人">
          <el-input v-model="form.owner_name" placeholder="请输入主负责人姓名" />
        </el-form-item>
        <el-form-item label="其他负责人">
          <el-input 
            v-model="form.cc_names" 
            type="textarea"
            :rows="2"
            placeholder="请输入其他负责人姓名，多个用逗号分隔" 
          />
        </el-form-item>
        <el-form-item label="费用">
          <el-input-number v-model="form.fee" :precision="2" :step="100" placeholder="请输入费用" style="width: 100%" />
        </el-form-item>
        <el-form-item label="备注" class="ledger-form-wide">
          <el-input
            v-model="form.notes"
            type="textarea"
            :rows="3"
            placeholder="请输入备注信息"
          />
        </el-form-item>
        <el-form-item label="启用状态">
          <el-switch
            v-model="form.status"
            :active-value="'active'"
            :inactive-value="'inactive'"
            active-text="启用"
            inactive-text="停用"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false" :disabled="formSubmitting">取消</el-button>
        <el-button type="primary" @click="submitForm" :loading="formSubmitting">
          {{ isEditing ? '更新' : '创建' }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import '@/styles/subscription.css'
import { ref, reactive, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useSubscriptionStore } from '@/stores/subscription'
import type { CreateSubscriptionDto, Subscription } from '@/api/types'

const router = useRouter()
const store = useSubscriptionStore()

const dialogVisible = ref(false)
const isEditing = ref(false)
const editingSubscriptionId = ref<number | null>(null)
const formSubmitting = ref(false)
const formRef = ref()

type SubscriptionForm = Omit<CreateSubscriptionDto, 'type_id'> & { type_id?: number }

const form = reactive<SubscriptionForm>({
  type_id: undefined,
  name: '',
  subject: '',
  start_date: null,
  current_expiry_date: '',
  next_reminder_start_date: null,
  renewal_period_value: 1,
  renewal_period_unit: 'month',
  remind_days_before: 30,
  reminder_mode: 'daily',
  owner_name: null,
  owner_user_id: null,
  cc_user_ids: null,
  cc_names: null,
  fee: null,
  notes: null,
  status: 'active'
})

const rules = {
  name: [{ required: true, message: '请输入事项名称', trigger: 'blur' }],
  type_id: [{ required: true, message: '请选择事项类型', trigger: 'change' }],
  subject: [{ required: true, message: '请输入所属主体', trigger: 'blur' }]
}

const searchForm = reactive({
  search: '',
  status: ''
})

const handleSearch = () => {
  store.pagination.page = 1
  store.fetchSubscriptions(searchForm)
}

const resetSearch = () => {
  searchForm.search = ''
  searchForm.status = ''
  store.pagination.page = 1
  store.fetchSubscriptions(searchForm)
}

const handleSizeChange = (size: number) => {
  store.pagination.limit = size
  store.fetchSubscriptions(searchForm)
}

const handleCurrentChange = (page: number) => {
  store.pagination.page = page
  store.fetchSubscriptions(searchForm)
}

const resetForm = () => {
  Object.assign(form, {
    type_id: undefined,
    name: '',
    subject: '',
    provider: null,
    start_date: null,
    current_expiry_date: '',
    next_reminder_start_date: null,
    renewal_period_value: 1,
    renewal_period_unit: 'month',
    remind_days_before: 30,
    owner_name: null,
    owner_user_id: null,
    cc_user_ids: null,
    cc_names: null,
    fee: null,
    notes: null,
    status: 'active'
  })
}

const showCreateDialog = () => {
  isEditing.value = false
  editingSubscriptionId.value = null
  resetForm()
  dialogVisible.value = true
}

const showEditDialog = (row: Subscription) => {
  isEditing.value = true
  editingSubscriptionId.value = row.id
  Object.assign(form, { ...row })
  dialogVisible.value = true
}

const submitForm = async () => {
  if (form.start_date && form.current_expiry_date && form.start_date > form.current_expiry_date) {
    ElMessage.error('订阅起始日期不能晚于当前到期日')
    return
  }
  await formRef.value.validate()
  if (form.type_id === undefined) return
  formSubmitting.value = true
  
  try {
    let response
    if (isEditing.value) {
      if (!editingSubscriptionId.value) {
        throw new Error('缺少正在编辑的订阅ID')
      }
      response = await store.updateSubscription(editingSubscriptionId.value, { ...form })
    } else {
      response = await store.createSubscription({ ...form, type_id: form.type_id })
    }
    
    if (response.success) {
      ElMessage.success(isEditing.value ? '更新成功' : '创建成功')
      dialogVisible.value = false
      editingSubscriptionId.value = null
      store.fetchSubscriptions(searchForm)
    } else {
      ElMessage.error(response.message || (isEditing.value ? '更新失败' : '创建失败'))
    }
  } catch (error: any) {
    ElMessage.error(error.message || '操作失败')
  } finally {
    formSubmitting.value = false
  }
}

const viewDetail = (row: Subscription) => {
  router.push(`/subscriptions/${row.id}`)
}

const toggleStatus = async (row: Subscription) => {
  if (row.status === 'active') {
    await store.disableSubscription(row.id)
    ElMessage.success('停用成功')
  } else {
    await store.enableSubscription(row.id)
    ElMessage.success('启用成功')
  }
  store.fetchSubscriptions(searchForm)
}

onMounted(() => {
  store.fetchSubscriptionTypes()
  store.fetchSubscriptions(searchForm)
})
</script>

<style scoped>
.subscription-list-container {
  min-width: 0;
}

.ledger-count {
  margin-left: 10px;
  font-size: 14px;
  font-weight: 400;
  color: var(--color-text-secondary);
  white-space: nowrap;
}

.ledger-filters :deep(.el-form-item) { margin-bottom: 0; }
.ledger-search { width: 300px; max-width: 100%; }
.ledger-status { width: 160px; }
.ledger-status :deep(.el-select) { width: 100%; }
.ledger-name { color: var(--color-primary); font-weight: 600; text-decoration: none; overflow-wrap: anywhere; }
.ledger-name:hover { text-decoration: underline; }
.ledger-secondary { margin-top: 4px; color: var(--color-text-secondary); font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.ledger-cell-text { overflow-wrap: anywhere; }
.ledger-row-actions { display: flex; align-items: center; gap: 0; white-space: nowrap; }
.ledger-row-actions :deep(.el-button + .el-button) { margin-left: 0; }
.ledger-notes { padding: 16px 24px; background: var(--color-bg-hover); }
.ledger-notes p { margin: 8px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.ledger-pagination { padding: 18px 20px; overflow-x: auto; border-top: 1px solid var(--color-border-lighter); }
.ledger-edit-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 20px; }
.ledger-edit-form :deep(.el-form-item) { min-width: 0; }
.ledger-form-wide { grid-column: 1 / -1; }

@media (max-width: 640px) {
  .ledger-edit-form { grid-template-columns: minmax(0, 1fr); }
  .ledger-search { width: 100%; }
  .ledger-status { flex: 1; min-width: 140px; }
}
</style>
