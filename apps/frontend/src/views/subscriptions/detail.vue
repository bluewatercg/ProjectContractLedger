<template>
  <div class="subscription-page" v-loading="store.loading">
    <header class="subscription-page-header">
      <div class="subscription-heading">
        <el-button class="back-button" link @click="goBack">← 返回订阅列表</el-button>
        <div class="detail-title-row">
          <h2 class="subscription-title">{{ subscription?.name || '订阅详情' }}</h2>
          <el-tag :type="subscription?.status === 'active' ? 'success' : 'info'">{{ subscription?.status === 'active' ? '已启用' : '已停用' }}</el-tag>
        </div>
        <p class="subscription-subtitle">{{ subscription?.subject || '未设置主体' }} · {{ subscription?.provider || '未设置服务商' }} · {{ subscription?.type?.name || '未设置类型' }}</p>
      </div>
      <div class="subscription-actions">
        <el-button type="primary" :disabled="!subscription || renewalSubmitting" @click="showRenewalDialog">登记续费</el-button>
        <el-button @click="editSubscription">编辑订阅</el-button>
        <el-popconfirm :title="`确定要${subscription?.status === 'active' ? '停用' : '恢复启用'}此项吗？`" @confirm="toggleStatus">
          <template #reference><el-button>{{ subscription?.status === 'active' ? '停用此项' : '恢复启用' }}</el-button></template>
        </el-popconfirm>
      </div>
    </header>

    <section class="subscription-panel subscription-metrics detail-summary" aria-label="订阅概览">
      <div class="subscription-metric">
        <div class="subscription-metric-label">当前到期日</div>
        <div class="subscription-metric-value subscription-number">{{ formatDate(subscription?.current_expiry_date) }}</div>
        <div class="subscription-metric-note">订阅时长 {{ durationLabel }}</div>
      </div>
      <div class="subscription-metric">
        <div class="subscription-metric-label">提醒开始日</div>
        <div class="subscription-metric-value subscription-number">{{ subscription?.reminder_mode === 'none' ? '不提醒' : formatDate(subscription?.next_reminder_start_date) }}</div>
        <div v-if="subscription && subscription.reminder_mode !== 'none'" class="subscription-metric-note">{{ reminderSummary(subscription.reminder_mode, subscription.remind_days_before, subscription.remind_days_after) }}</div>
      </div>
      <div class="subscription-metric">
        <div class="subscription-metric-label">本期登记费用</div>
        <div class="subscription-metric-value subscription-number">{{ subscription?.fee != null ? formatCurrency(Number(subscription.fee)) : '未设置' }}</div>
        <div class="subscription-metric-note">非累计费用</div>
      </div>
    </section>

    <div class="detail-overview">
      <section class="subscription-panel expense-panel">
        <div class="subscription-panel-header">
          <h3 class="subscription-section-title">费用统计</h3>
          <el-radio-group v-model="statsViewMode" size="small" aria-label="费用统计时间维度">
            <el-radio-button value="year">按年</el-radio-button>
            <el-radio-button value="month">按月</el-radio-button>
          </el-radio-group>
        </div>
        <div class="subscription-metrics expense-metrics">
          <div class="subscription-metric"><div class="subscription-metric-label">累计费用</div><div class="subscription-metric-value subscription-number">{{ formatCurrency(statsTotalSum) }}</div></div>
          <div class="subscription-metric"><div class="subscription-metric-label">交易笔数</div><div class="subscription-metric-value subscription-number">{{ statsTotalCount }}</div></div>
          <div class="subscription-metric"><div class="subscription-metric-label">平均每笔</div><div class="subscription-metric-value subscription-number">{{ formatCurrency(statsTotalAvg) }}</div></div>
        </div>
        <p v-if="statsIncompleteFeeCount > 0" class="fee-note subscription-muted">{{ statsIncompleteFeeCount }} 条记录未填费用，未计入统计</p>
        <div v-show="statsByPeriod.length > 0" ref="statsChartRef" class="stats-chart" role="img" aria-label="续费费用按时间统计柱状图"></div>
        <div v-if="statsByPeriod.length === 0" class="subscription-empty chart-empty">暂无统计数据</div>
      </section>
      <section class="subscription-panel">
        <div class="subscription-panel-header"><h3 class="subscription-section-title">订阅信息</h3></div>
        <dl class="subscription-info-grid detail-info">
          <div class="subscription-info-item"><dt>事项类型</dt><dd>{{ subscription?.type?.name || '—' }}</dd></div>
          <div class="subscription-info-item"><dt>所属主体</dt><dd>{{ subscription?.subject || '—' }}</dd></div>
          <div class="subscription-info-item"><dt>服务商</dt><dd>{{ subscription?.provider || '—' }}</dd></div>
          <div class="subscription-info-item"><dt>起始日期</dt><dd>{{ formatDate(subscription?.start_date) }}</dd></div>
          <div class="subscription-info-item"><dt>订阅时长</dt><dd>{{ durationLabel }}</dd></div>
          <div class="subscription-info-item"><dt>续费周期</dt><dd>{{ subscription?.renewal_period_value ?? '—' }} {{ ({ day: '天', month: '月', year: '年' })[subscription?.renewal_period_unit || 'month'] }}</dd></div>
          <div class="subscription-info-item"><dt>主负责人</dt><dd>{{ subscription?.owner_name || '未设置' }}</dd></div>
          <div class="subscription-info-item"><dt>其他负责人</dt><dd>{{ subscription?.cc_names || '未设置' }}</dd></div>
          <div class="subscription-info-item"><dt>提醒设置</dt><dd>{{ subscription ? reminderSummary(subscription.reminder_mode, subscription.remind_days_before, subscription.remind_days_after) : '—' }}</dd></div>
          <div class="subscription-info-item info-wide"><dt>续费入口</dt><dd>
            <el-link v-if="isHttpUrl(subscription?.renewal_url)" :href="subscription?.renewal_url || ''" type="primary" target="_blank" rel="noopener noreferrer">{{ subscription?.renewal_url }}</el-link>
            <span v-else>{{ subscription?.renewal_url || '—' }}</span>
          </dd></div>
          <div class="subscription-info-item info-wide"><dt>备注</dt><dd>{{ subscription?.notes || '无备注' }}</dd></div>
        </dl>
      </section>
    </div>

    <section class="subscription-panel renewal-panel">
      <div class="subscription-panel-header"><h3 class="subscription-section-title">续费记录 <span class="subscription-muted">{{ renewalLogs.length }} 条</span></h3><span class="subscription-muted">展开记录查看合同与发票</span></div>
      <div v-if="estimatedExpiry" class="period-warning">
        <span>按周期推算，最近一期至 {{ estimatedExpiry }}，与当前到期日 {{ formatDate(subscription?.current_expiry_date) }} 不一致。请在续费前核对。</span>
        <el-button link type="primary" @click="reviewExpiry">用推算日期编辑订阅</el-button>
      </div>
      <el-table class="subscription-table" :data="renewalLogs" row-key="id" :expand-row-keys="expandedRowId === null ? [] : [expandedRowId]" @expand-change="handleExpandChange" :row-class-name="tableRowClassName" empty-text="暂无续费记录，点击「登记续费」添加" style="width: 100%">
        <el-table-column type="expand" width="44">
          <template #default>
            <div class="attachment-region" v-loading="attachmentsLoading">
              <h4>合同与发票附件</h4>
              <el-table :data="expandedAttachments" size="small" empty-text="暂无附件">
                <el-table-column label="类型" width="80"><template #default="{ row }"><el-tag size="small" :type="row.attachment_type === 'contract' ? 'warning' : 'success'">{{ row.attachment_type === 'contract' ? '合同' : '发票' }}</el-tag></template></el-table-column>
                <el-table-column prop="file_name" label="文件名" min-width="180" />
                <el-table-column label="大小" width="100"><template #default="{ row }">{{ formatFileSize(row.file_size) }}</template></el-table-column>
                <el-table-column label="上传时间" width="120"><template #default="{ row }">{{ formatDate(row.uploaded_at) }}</template></el-table-column>
                <el-table-column label="操作" width="180"><template #default="{ row }"><el-button size="small" link type="primary" @click="previewAttachment(row)">预览</el-button><el-button size="small" link type="primary" @click="downloadAttachment(row)">下载</el-button><el-button size="small" link type="danger" @click="deleteAttachment(row)">删除</el-button></template></el-table-column>
              </el-table>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="实际续费日" width="115"><template #default="{ row }">{{ formatDate(row.renewal_date) }}</template></el-table-column>
        <el-table-column label="服务期（含首尾两天）" min-width="226">
          <template #default="{ row }">
            <span class="subscription-number">{{ formatExpiryDate(row.serviceStart) }} 至 {{ formatExpiryDate(row.serviceEnd) }}</span>
            <div v-if="row.estimated" class="record-secondary">按周期推算</div>
            <div v-else-if="row.renewal_period_value" class="record-secondary">续费 {{ row.renewal_period_value }} {{ periodLabels[row.renewal_period_unit as PeriodUnit] }}</div>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="95"><template #default="{ row }"><el-tag size="small" :type="getStatusTagType(row.status)">{{ getStatusText(row.status) }}</el-tag></template></el-table-column>
        <el-table-column label="费用" min-width="145" align="right"><template #default="{ row }"><span class="subscription-number">{{ row.fee != null ? formatCurrency(Number(row.fee)) : '未填写' }}</span></template></el-table-column>
        <el-table-column label="提醒安排" min-width="165">
          <template #default="{ row }">
            <div v-if="row.reminder_mode !== 'none'">{{ formatDate(row.next_reminder_date) }}</div>
            <div class="record-secondary">{{ reminderSummary(row.reminder_mode, row.remind_days_before, row.remind_days_after) }}</div>
          </template>
        </el-table-column>
        <el-table-column label="续费方式 / 备注" min-width="190"><template #default="{ row }"><el-link v-if="isHttpUrl(row.renewal_method)" type="primary" :href="row.renewal_method || ''" target="_blank" rel="noopener noreferrer">{{ row.renewal_method }}</el-link><span v-else>{{ row.renewal_method || '—' }}</span><div v-if="row.remarks" class="record-secondary">{{ row.remarks }}</div></template></el-table-column>
        <el-table-column label="操作人 / 时间" min-width="125"><template #default="{ row }"><div>{{ row.operator?.username || '—' }}</div><div class="record-secondary">{{ formatDate(row.created_at) }}</div></template></el-table-column>
        <el-table-column label="附件" width="100"><template #default="{ row }"><el-button size="small" link type="primary" :aria-expanded="expandedRowId === row.id" @click="expandRow(row)">{{ expandedRowId === row.id ? '收起' : '查看' }}{{ row.attachments ? ` (${row.attachments.length})` : '' }}</el-button></template></el-table-column>
        <el-table-column label="操作" width="130" fixed="right"><template #default="{ row }"><el-button size="small" link type="primary" @click="editRenewalRecord(row)">编辑</el-button><el-button size="small" link type="danger" @click="deleteRenewalRecord(row)">删除</el-button></template></el-table-column>
      </el-table>
    </section>
    <!-- 编辑订阅对话框 -->
    <el-dialog class="subscription-dialog" title="编辑订阅" v-model="subscriptionDialogVisible" width="min(600px, calc(100vw - 32px))" destroy-on-close>
      <el-form :model="subscriptionForm" :rules="subscriptionRules" ref="subscriptionFormRef" label-position="top" class="subscription-form-grid" :disabled="subscriptionSubmitting">
        <el-form-item label="事项名称" prop="name">
          <el-input v-model="subscriptionForm.name" placeholder="请输入事项名称" />
        </el-form-item>
        <el-form-item label="事项类型" prop="type_id">
          <el-select v-model="subscriptionForm.type_id" placeholder="请选择事项类型" style="width: 100%">
            <el-option
              v-if="subscriptionForm.type_id != null && !store.subscriptionTypes.some(type => type.id === subscriptionForm.type_id)"
              :value="subscriptionForm.type_id" :label="subscription?.type?.name?.trim() || '原事项类型不可用'" disabled
            />
            <el-option v-for="type in store.subscriptionTypes" :key="type.id" :label="type.name?.trim() || '未命名类型'" :value="type.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="所属主体" prop="subject">
          <el-input v-model="subscriptionForm.subject" placeholder="请输入所属主体" />
        </el-form-item>
        <el-form-item label="服务商">
          <el-input v-model="subscriptionForm.provider" placeholder="请输入服务商" />
        </el-form-item>
        <el-form-item label="订阅起始日期">
          <el-date-picker v-model="subscriptionForm.start_date" value-format="YYYY-MM-DD" type="date" style="width: 100%" />
        </el-form-item>
        <ScheduleFields :form="subscriptionForm" />
        <el-form-item label="续费入口">
          <el-input v-model="subscriptionForm.renewal_url" placeholder="续费网址或办理方式" />
        </el-form-item>
        <el-form-item label="主负责人">
          <el-input v-model="subscriptionForm.owner_name" placeholder="请输入主负责人姓名" />
        </el-form-item>
        <el-form-item label="其他负责人">
          <el-input v-model="subscriptionForm.cc_names" type="textarea" :rows="2" placeholder="请输入其他负责人姓名，多个用逗号分隔" />
        </el-form-item>
        <el-form-item label="费用">
          <el-input-number v-model="subscriptionForm.fee" :precision="2" :step="100" style="width: 100%" />
        </el-form-item>
        <el-form-item label="备注" class="subscription-form-wide">
          <el-input v-model="subscriptionForm.notes" type="textarea" :rows="3" placeholder="请输入备注信息" />
        </el-form-item>
        <el-form-item label="启用状态">
          <el-switch v-model="subscriptionForm.status" :active-value="'active'" :inactive-value="'inactive'" active-text="启用" inactive-text="停用" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="subscriptionDialogVisible = false" :disabled="subscriptionSubmitting">取消</el-button>
        <el-button type="primary" @click="submitSubscriptionForm" :loading="subscriptionSubmitting">保存</el-button>
      </template>
    </el-dialog>

    <!-- 登记续费对话框 -->
    <el-dialog 
      :title="editingRenewalRecord ? '编辑续费记录' : '登记续费'" 
      v-model="renewalDialogVisible" 
      width="min(700px, calc(100vw - 32px))"
      destroy-on-close
      class="subscription-dialog"
    >
      <el-form 
        :model="renewalForm" 
        :rules="renewalRules" 
        ref="renewalFormRef"
        label-position="top"
        :disabled="renewalSubmitting"
      >
        <div class="subscription-form-grid">
          <div class="renewal-context subscription-form-wide">
            <strong>{{ subscription?.name }}</strong>
            <span v-if="editingRenewalRecord">
              {{ editingRenewalRecord.estimated ? '按周期推算' : '服务期' }}：{{ formatExpiryDate(editingRenewalRecord.serviceStart) }} 至 {{ formatExpiryDate(editingRenewalRecord.serviceEnd) }}
            </span>
            <span v-else aria-live="polite">本次服务期：{{ addSubscriptionPeriod(renewalForm.previous_expiry_date, 1, 'day') }} 至 {{ formatExpiryDate(renewalForm.current_expiry_date) }}</span>
          </div>
          <p v-if="!editingRenewalRecord && estimatedExpiry" class="period-warning subscription-form-wide" role="alert">
            本次按已保存的到期日 {{ renewalForm.previous_expiry_date }} 顺延。历史记录推算至 {{ estimatedExpiry }}，如需调整，请先取消并核对订阅。
          </p>
          <el-form-item label="实际续费日期" prop="renewal_date">
            <el-date-picker v-model="renewalForm.renewal_date" value-format="YYYY-MM-DD" type="date" style="width: 100%" />
          </el-form-item>
          <template v-if="editingRenewalRecord">
            <div v-if="!editingRenewalRecord.previous_expiry_date || !editingRenewalRecord.new_expiry_date" class="period-override">
              <el-button link type="primary" @click="manualDates = !manualDates">{{ manualDates ? '取消补录' : '手动补录到期日' }}</el-button>
            </div>
            <template v-if="manualDates">
              <el-form-item label="原到期日（本期开始前一天）">
                <el-date-picker v-model="renewalForm.previous_expiry_date" value-format="YYYY-MM-DD" type="date" :disabled="!!editingRenewalRecord.previous_expiry_date" />
              </el-form-item>
              <el-form-item label="新到期日（本期最后一天）">
                <el-date-picker v-model="renewalForm.current_expiry_date" value-format="YYYY-MM-DD" type="date" :disabled="!!editingRenewalRecord.new_expiry_date" />
              </el-form-item>
              <p class="subscription-muted subscription-form-wide">补录后日期锁定，不改变当前订阅的到期日和提醒。</p>
            </template>
          </template>
          <ScheduleFields v-else :form="renewalForm" :previous="renewalForm.previous_expiry_date" :start="subscription?.start_date" />
        </div>
        <div class="subscription-form-grid">
          <el-form-item label="费用">
              <el-input-number 
                v-model="renewalForm.fee" 
                :precision="2" 
                :step="100" 
                placeholder="费用金额"
                style="width: 100%"
              />
            </el-form-item>
          
            <el-form-item label="续费方式">
              <el-input 
                v-model="renewalForm.renewal_method" 
                placeholder="续费方式，如：个人代付，发票报销"
              />
            </el-form-item>
        </div>
        <el-form-item label="备注">
          <el-input 
            v-model="renewalForm.remarks" 
            type="textarea"
            :rows="3"
            placeholder="备注信息" 
          />
        </el-form-item>
        <el-form-item label="续费合同">
          <el-upload
            :auto-upload="false"
            :show-file-list="false"
            :on-change="(file: UploadFile) => handleFileChange(file, 'contract')"
            :before-remove="() => !renewalSubmitting"
            :disabled="renewalSubmitting"
          >
            <template #trigger><el-button plain>选取文件</el-button></template>
          </el-upload>
          <div v-if="contractFile" class="file-info">
            {{ contractFile.name }} ({{ formatFileSize(contractFile.size) }})
            <el-button size="small" type="danger" @click="removeFile('contract')">删除</el-button>
          </div>
        </el-form-item>
        <el-form-item label="续费发票">
          <el-upload
            :auto-upload="false"
            :show-file-list="false"
            :on-change="(file: UploadFile) => handleFileChange(file, 'invoice')"
            :before-remove="() => !renewalSubmitting"
            :disabled="renewalSubmitting"
          >
            <template #trigger><el-button plain>选取文件</el-button></template>
          </el-upload>
          <div v-if="invoiceFile" class="file-info">
            {{ invoiceFile.name }} ({{ formatFileSize(invoiceFile.size) }})
            <el-button size="small" type="danger" @click="removeFile('invoice')">删除</el-button>
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="renewalDialogVisible = false" :disabled="renewalSubmitting">取消</el-button>
        <el-button type="primary" @click="submitRenewalForm" :loading="renewalSubmitting">
          {{ editingRenewalRecord ? '更新' : '保存续费' }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch, nextTick, onBeforeUnmount } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ElMessage, ElMessageBox, type UploadFile } from 'element-plus'
import * as echarts from 'echarts'
import { useSubscriptionStore } from '@/stores/subscription'
import { subscriptionApi, type Subscription, type SubscriptionRenewalRecord } from '@/api/subscription'
import type { SubscriptionRenewalAttachment } from '@/api/types'
import { DEFAULT_REMIND_DAYS_BEFORE, formatSubscriptionDuration, addSubscriptionPeriod, reminderStart, reminderSummary, renewalHistory, subscriptionExpiry } from '@/utils/subscription-duration'
import ScheduleFields from './ScheduleFields.vue'

type PeriodUnit = Subscription['renewal_period_unit']
const periodLabels = { day: '天', month: '月', year: '年' }
import { createModernBarChart } from '@/utils/chartTheme'
import '@/styles/subscription.css'

const router = useRouter()
const route = useRoute()
const store = useSubscriptionStore()

const subscriptionId = computed(() => Number(route.params.id))

const subscription = computed(() => store.currentSubscription)
const renewalLogs = computed(() => renewalHistory(store.renewalLogs, subscription.value))
const estimatedExpiry = computed(() => {
  const latest = renewalLogs.value.find(row => row.status !== 'voided')
  return latest?.estimated && !latest.new_expiry_date && latest.serviceEnd !== subscription.value?.current_expiry_date
    ? latest.serviceEnd : ''
})
const durationLabel = computed(() => formatSubscriptionDuration(subscription.value?.start_date, subscription.value?.current_expiry_date))

const renewalDialogVisible = ref(false)
const renewalSubmitting = ref(false)
const editingRenewalRecord = ref<(typeof renewalLogs.value)[number] | null>(null)
const manualDates = ref(false)
const renewalFormRef = ref()
const expandedRowId = ref<number | null>(null)
const attachmentsLoading = ref(false)
const expandedAttachments = ref<SubscriptionRenewalAttachment[]>([])

const subscriptionDialogVisible = ref(false)
const subscriptionSubmitting = ref(false)
const subscriptionFormRef = ref()
const subscriptionForm = reactive({
  type_id: undefined as number | undefined,
  name: '',
  subject: '',
  provider: null as string | null,
  renewal_url: null as string | null,
  start_date: null as string | null,
  current_expiry_date: '',
  next_reminder_start_date: null as string | null,
  renewal_period_value: 1,
  renewal_period_unit: 'month' as PeriodUnit,
  remind_days_before: DEFAULT_REMIND_DAYS_BEFORE,
  reminder_mode: 'daily' as Subscription['reminder_mode'],
  remind_days_after: 0,
  owner_name: null,
  cc_names: null,
  fee: null,
  notes: null,
  status: 'active' as Subscription['status']
})

const renewalForm = reactive({
  renewal_date: null as string | null,
  previous_expiry_date: '',
  current_expiry_date: '',
  renewal_period_value: 1,
  renewal_period_unit: 'month' as PeriodUnit,
  next_reminder_start_date: null as string | null,
  remind_days_before: DEFAULT_REMIND_DAYS_BEFORE,
  remind_days_after: 0,
  reminder_mode: 'daily' as Subscription['reminder_mode'],
  fee: null as number | null,
  renewal_method: null as string | null,
  remarks: null as string | null,
})

const contractFile = ref<File | null | undefined>(null)
const invoiceFile = ref<File | null | undefined>(null)

const statsViewMode = ref<'year' | 'month'>('year')

// 排除已作废(status=voided)的记录
const validRenewals = computed(() =>
  store.renewalLogs.filter(r => r.status === 'active' || r.status === 'completed')
)

const statsIncompleteFeeCount = computed(
  () => validRenewals.value.filter(r => r.fee == null || isNaN(Number(r.fee))).length
)

const formatCurrency = (x: number) => '¥' + Number(x).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const statsByPeriod = computed(() => {
  const map = new Map<string, { count: number; sum: number }>()
  for (const r of validRenewals.value) {
    const fee = Number(r.fee)
    if (isNaN(fee)) continue
    const date = r.renewal_date || ''
    const key = statsViewMode.value === 'year' ? date.slice(0, 4) : date.slice(0, 7)
    if (!key) continue
    const entry = map.get(key) || { count: 0, sum: 0 }
    entry.count += 1
    entry.sum += fee
    map.set(key, entry)
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, val]) => ({
      label: statsViewMode.value === 'year'
        ? key
        : `${key.slice(0, 4)}年${parseInt(key.slice(5, 7), 10)}月`,
      count: val.count,
      sum: val.sum,
      avg: val.sum / val.count
    }))
})

const statsTotalCount = computed(() =>
  statsByPeriod.value.reduce((acc, row) => acc + row.count, 0)
)
const statsTotalSum = computed(() =>
  statsByPeriod.value.reduce((acc, row) => acc + row.sum, 0)
)
const statsTotalAvg = computed(() =>
  statsTotalCount.value === 0 ? 0 : statsTotalSum.value / statsTotalCount.value
)

// ---- 费用柱状图 ----
const statsChartRef = ref<HTMLElement>()
let statsChart: echarts.ECharts | null = null

const renderStatsChart = () => {
  if (!statsChartRef.value || statsByPeriod.value.length === 0) return
  if (!statsChart) {
    statsChart = echarts.init(statsChartRef.value)
  }
  const data = statsByPeriod.value
  const categories = data.map(row => row.label)
  const fees = data.map(row => Number(row.sum.toFixed(2)))
  statsChart.setOption(
    {
      ...createModernBarChart({
        categories,
        series: [{ name: '总费用', data: fees }]
      }),
      animation: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      legend: { show: false },
      grid: { top: 24, right: 24, bottom: 36, left: 24, containLabel: true }
    },
    true
  )
  statsChart.resize()
}

const handleStatsResize = () => statsChart?.resize()

// 数据或维度变化时重绘
watch([statsByPeriod, statsViewMode], () => {
  nextTick(() => renderStatsChart())
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleStatsResize)
  statsChart?.dispose()
  statsChart = null
})

const renewalRules = {
  renewal_date: [{ required: true, message: '请选择续费日期', trigger: 'change' }]
}

const subscriptionRules = {
  name: [{ required: true, message: '请输入事项名称', trigger: 'blur' }],
  type_id: [{ required: true, message: '请选择事项类型', trigger: 'change' }],
  subject: [{ required: true, message: '请输入所属主体', trigger: 'blur' }]
}

const goBack = () => {
  router.push('/subscriptions')
}

const originalExpiry = ref<string | null>(null)

const editSubscription = () => {
  if (!subscription.value) return
  originalExpiry.value = subscription.value.current_expiry_date ?? null
  Object.assign(subscriptionForm, {
    type_id: subscription.value.type_id,
    name: subscription.value.name,
    subject: subscription.value.subject,
    provider: subscription.value.provider,
    renewal_url: subscription.value.renewal_url,
    start_date: subscription.value.start_date ? String(subscription.value.start_date).split('T')[0] : null,
    current_expiry_date: subscription.value.current_expiry_date ? String(subscription.value.current_expiry_date).split('T')[0] : '',
    next_reminder_start_date: subscription.value.next_reminder_start_date ? String(subscription.value.next_reminder_start_date).split('T')[0] : null,
    renewal_period_value: subscription.value.renewal_period_value ?? 1,
    renewal_period_unit: subscription.value.renewal_period_unit ?? 'month',
    remind_days_before: subscription.value.remind_days_before ?? DEFAULT_REMIND_DAYS_BEFORE,
    remind_days_after: subscription.value.remind_days_after ?? 0,
    reminder_mode: subscription.value.reminder_mode || 'daily',
    owner_name: subscription.value.owner_name,
    cc_names: subscription.value.cc_names,
    fee: subscription.value.fee,
    notes: subscription.value.notes,
    status: subscription.value.status
  })
  subscriptionDialogVisible.value = true
}

const reviewExpiry = () => {
  editSubscription()
  subscriptionForm.current_expiry_date = estimatedExpiry.value
  subscriptionForm.next_reminder_start_date = subscriptionForm.reminder_mode === 'none' ? null
    : reminderStart(estimatedExpiry.value, subscriptionForm.remind_days_before)
}

const submitSubscriptionForm = async () => {
  if (!subscriptionFormRef.value) return
  if (!await subscriptionFormRef.value.validate().catch(() => false) || subscriptionSubmitting.value) return
  if (subscriptionForm.start_date && subscriptionForm.current_expiry_date && subscriptionForm.start_date > subscriptionForm.current_expiry_date) {
    ElMessage.error('订阅起始日期不能晚于当前到期日')
    return
  }
  subscriptionSubmitting.value = true
  try {
    const response = await store.updateSubscription(subscriptionId.value, {
      ...subscriptionForm, previous_expiry_date: originalExpiry.value
    })
    if (response.success) {
      ElMessage.success('订阅更新成功')
      subscriptionDialogVisible.value = false
      await store.fetchSubscription(subscriptionId.value)
      await store.fetchRenewalLogs(subscriptionId.value)
    } else {
      ElMessage.error(response.message || '订阅更新失败')
    }
  } catch (error: any) {
    ElMessage.error(error.message || '订阅更新失败')
  } finally {
    subscriptionSubmitting.value = false
  }
}

const toggleStatus = async () => {
  if (subscription.value?.status === 'active') {
    await store.disableSubscription(subscriptionId.value)
    ElMessage.success('停用成功')
  } else {
    await store.enableSubscription(subscriptionId.value)
    ElMessage.success('启用成功')
  }
  await store.fetchSubscription(subscriptionId.value)
}

const showRenewalDialog = () => {
  const sub = subscription.value
  if (!sub?.current_expiry_date) {
    ElMessage.warning('请先编辑订阅，设置当前到期日')
    return
  }
  editingRenewalRecord.value = null
  manualDates.value = false
  const previous = sub.current_expiry_date.slice(0, 10)
  const value = sub.renewal_period_value ?? 1
  const unit = sub.renewal_period_unit ?? 'month'
  const expiry = subscriptionExpiry(sub.start_date, value, unit, previous)
  const before = sub.remind_days_before ?? DEFAULT_REMIND_DAYS_BEFORE
  Object.assign(renewalForm, {
    renewal_date: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date()),
    previous_expiry_date: previous,
    current_expiry_date: expiry,
    renewal_period_value: value,
    renewal_period_unit: unit,
    next_reminder_start_date: sub.reminder_mode === 'none' ? null : reminderStart(expiry, before),
    remind_days_before: before,
    remind_days_after: sub.remind_days_after ?? 0,
    reminder_mode: sub.reminder_mode,
    fee: sub.fee == null ? null : Number(sub.fee),
    renewal_method: null,
    remarks: null
  })
  contractFile.value = null
  invoiceFile.value = null
  renewalDialogVisible.value = true
}

const editRenewalRecord = (row: (typeof renewalLogs.value)[number]) => {
  editingRenewalRecord.value = row
  manualDates.value = false
  Object.assign(renewalForm, {
    renewal_date: row.renewal_date,
    previous_expiry_date: row.previous_expiry_date || '',
    current_expiry_date: row.new_expiry_date || '',
    fee: row.fee,
    renewal_method: row.renewal_method,
    remarks: row.remarks,
  })
  contractFile.value = null
  invoiceFile.value = null
  renewalDialogVisible.value = true
}

const submitRenewalForm = async () => {
  if (renewalSubmitting.value || !await renewalFormRef.value.validate().catch(() => false)) return
  const { renewal_date, fee, renewal_method, remarks, previous_expiry_date, current_expiry_date,
    next_reminder_start_date, renewal_period_value, renewal_period_unit, reminder_mode,
    remind_days_before, remind_days_after } = renewalForm
  if (manualDates.value && (!previous_expiry_date || !current_expiry_date)) {
    ElMessage.error('原到期日和新到期日必须同时填写')
    return
  }
  if (manualDates.value && current_expiry_date <= previous_expiry_date) {
    ElMessage.error('新到期日必须晚于原到期日')
    return
  }
  renewalSubmitting.value = true
  const id = subscriptionId.value
  try {
    const details = { renewal_date, fee, renewal_method, remarks }
    const dateSnapshot = { previous_expiry_date, new_expiry_date: current_expiry_date }
    const response = editingRenewalRecord.value
      ? await subscriptionApi.updateRenewalRecord(editingRenewalRecord.value.id, manualDates.value ? { ...details, ...dateSnapshot } : details)
      : await subscriptionApi.createRenewalRecord(id, {
          ...details, ...dateSnapshot, renewal_period_value, renewal_period_unit,
          next_reminder_date: next_reminder_start_date, reminder_mode,
          remind_days_before, remind_days_after
        })
    if (response.success && response.data) {
      const recordId = response.data.id
      renewalDialogVisible.value = false
      ElMessage.success(editingRenewalRecord.value ? '更新续费记录成功' : '登记续费成功')
      try {
        if (contractFile.value) await uploadRenewalAttachment(recordId, 'contract', contractFile.value)
        if (invoiceFile.value) await uploadRenewalAttachment(recordId, 'invoice', invoiceFile.value)
      } catch {
        ElMessage.warning('续费已保存，附件未全部上传。请编辑该记录补传，不要重复登记。')
      }
      await store.fetchSubscription(id)
      await store.fetchRenewalLogs(id)
      if (expandedRowId.value === recordId) await loadAttachments(recordId)
    } else {
      ElMessage.error(response.message || (editingRenewalRecord.value ? '更新续费记录失败' : '登记续费失败'))
    }
  } catch (error: any) {
    ElMessage.error(error.message || '操作失败')
  } finally {
    renewalSubmitting.value = false
  }
}

const deleteRenewalRecord = async (row: SubscriptionRenewalRecord) => {
  await ElMessageBox.confirm('确定删除这条续费记录吗？其名下合同/发票附件也会一并删除，但不会自动回滚当前订阅到期日。', '删除续费记录', { type: 'warning' })
  const response = await subscriptionApi.deleteRenewalRecord(row.id)
  if (response.success) {
    ElMessage.success('续费记录已删除')
    if (expandedRowId.value === row.id) {
      expandedRowId.value = null
      expandedAttachments.value = []
    }
    store.fetchRenewalLogs(subscriptionId.value)
  } else {
    ElMessage.error(response.message || '删除失败')
  }
}

const loadAttachments = async (recordId: number) => {
  if (expandedRowId.value === recordId) attachmentsLoading.value = true
  try {
    const response = await subscriptionApi.getRenewalRecordAttachments(recordId)
    const attachments = response.data || []
    const row = store.renewalLogs.find(log => log.id === recordId)
    if (row) row.attachments = attachments
    if (expandedRowId.value === recordId) expandedAttachments.value = attachments
  } catch (error) {
    console.error('获取附件失败:', error)
    if (expandedRowId.value === recordId) {
      expandedAttachments.value = []
      ElMessage.error('获取附件失败，请收起后重试')
    }
  } finally {
    if (expandedRowId.value === recordId) attachmentsLoading.value = false
  }
}

const setExpandedRow = async (row: SubscriptionRenewalRecord, expanded: boolean) => {
  expandedRowId.value = expanded ? row.id : null
  expandedAttachments.value = expanded ? row.attachments || [] : []
  attachmentsLoading.value = false
  if (expanded) await loadAttachments(row.id)
}

const expandRow = (row: SubscriptionRenewalRecord) => setExpandedRow(row, expandedRowId.value !== row.id)

const handleExpandChange = (row: SubscriptionRenewalRecord, expandedRows: SubscriptionRenewalRecord[]) => {
  const expanded = expandedRows.some(item => item.id === row.id)
  if (expanded || expandedRowId.value === row.id) void setExpandedRow(row, expanded)
}

const tableRowClassName = ({ row }: { row: SubscriptionRenewalRecord }) => {
  if (row.status === 'active') {
    return 'active-row'
  }
  return ''
}

const getStatusTagType = (status: string) => {
  switch (status) {
    case 'active': return 'success'
    case 'completed': return 'info'
    case 'voided': return 'danger'
    default: return 'info'
  }
}

const getStatusText = (status: string) => {
  switch (status) {
    case 'active': return '生效中'
    case 'completed': return '已完成'
    case 'voided': return '已作废'
    default: return status
  }
}

const formatDate = (value?: string | null) => value ? String(value).split('T')[0] : '—'
const formatExpiryDate = (value?: string | null) => value ? String(value).split('T')[0] : '未记录'
const isHttpUrl = (value?: string | null) => /^https?:\/\/.+/.test(value || '')
const formatFileSize = (bytes?: number) => {
  if (bytes === undefined || bytes === null) return '-'
  if (bytes < 1024) return bytes + ' B'
  else if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  else return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

const handleFileChange = (file: UploadFile, type: 'contract' | 'invoice') => {
  if (type === 'contract') {
    contractFile.value = file.raw
  } else {
    invoiceFile.value = file.raw
  }
}

const removeFile = (type: 'contract' | 'invoice') => {
  if (type === 'contract') {
    contractFile.value = null
  } else {
    invoiceFile.value = null
  }
}

const uploadRenewalAttachment = async (recordId: number, attachmentType: 'contract' | 'invoice', file: File) => {
  const formData = new FormData()
  formData.append('file', file)
  const response = await subscriptionApi.uploadAttachment(recordId, attachmentType, formData)
  if (!response.success) {
    throw new Error(response.message || '附件上传失败')
  }
}

const previewAttachment = async (attachment: SubscriptionRenewalAttachment) => {
  const previewWindow = window.open('about:blank', '_blank')
  if (!previewWindow) {
    ElMessage.error('浏览器拦截了预览窗口')
    return
  }

  try {
    const blob = await subscriptionApi.previewAttachment(attachment.attachment_id)
    const url = URL.createObjectURL(blob)
    previewWindow.location.href = url
    window.setTimeout(() => URL.revokeObjectURL(url), 60000)
  } catch (error) {
    previewWindow.close()
    ElMessage.error(error instanceof Error ? error.message : '预览附件失败')
  }
}

const downloadAttachment = async (attachment: SubscriptionRenewalAttachment) => {
  try {
    const blob = await subscriptionApi.previewAttachment(attachment.attachment_id)
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = attachment.file_name
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 60000)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '下载附件失败')
  }
}

const deleteAttachment = async (attachment: SubscriptionRenewalAttachment) => {
  await ElMessageBox.confirm('确定删除这个附件吗？', '删除附件', { type: 'warning' })
  const response = await store.deleteRenewalAttachment(attachment.attachment_id)
  if (response.success) {
    ElMessage.success('附件已删除')
    if (expandedRowId.value) {
      await loadAttachments(expandedRowId.value)
    }
  } else {
    ElMessage.error(response.message || '删除失败')
  }
}

onMounted(async () => {
  await store.fetchSubscriptionTypes()
  await store.fetchSubscription(subscriptionId.value)
  await store.fetchRenewalLogs(subscriptionId.value)
  window.addEventListener('resize', handleStatsResize)
  await nextTick()
  renderStatsChart()
})
</script>

<style scoped>
.renewal-context { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; background: var(--color-bg-hover); padding: 12px 16px; border-radius: 8px; margin-bottom: 16px; overflow-wrap: anywhere; }
.period-warning { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px 20px; background: var(--el-color-warning-light-9); font-size: 14px; }
.period-override { display: flex; align-items: center; margin-bottom: 18px; }
.back-button { margin-bottom: 8px; }
.detail-title-row { display: flex; align-items: center; gap: 12px; }
.detail-title-row .subscription-title { overflow-wrap: anywhere; }
.detail-title-row .el-tag { flex-shrink: 0; }
.detail-summary .subscription-metric:first-child { background: var(--color-bg-hover); }
.detail-overview { display: grid; grid-template-columns: minmax(0, 3fr) minmax(340px, 2fr); gap: var(--spacing-5); align-items: start; }
.detail-overview > * { min-width: 0; }
.expense-metrics .subscription-metric { padding: var(--spacing-4) var(--spacing-5); }
.expense-metrics .subscription-metric-value { font-size: var(--font-size-xl); }
.fee-note { padding: 0 20px; margin: 0; font-size: 12px; }
.stats-chart { width: 100%; height: 270px; }
.chart-empty { min-height: 270px; display: grid; place-items: center; }
.detail-info { padding: var(--spacing-5) var(--spacing-6); margin: 0; gap: var(--spacing-4); }
.info-wide { grid-column: 1 / -1; }
.detail-info dd, .record-secondary, :deep(.el-table .cell), :deep(.el-link__inner) { overflow-wrap: anywhere; }
.record-secondary { margin-top: 4px; font-size: 12px; color: var(--color-text-secondary); line-height: 1.5; }
.attachment-region { padding: 16px 24px; background: var(--color-bg-hover); min-height: 90px; }
.attachment-region h4 { margin: 0 0 12px; font-size: 14px; }
.file-info { margin-top: 8px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 8px 12px; background: var(--color-bg-hover); border-radius: 6px; overflow-wrap: anywhere; }
:deep(.active-row) { --el-table-tr-bg-color: var(--color-bg-active); }
@media (max-width: 1100px) {
  .detail-overview { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 640px) {
  .detail-title-row { align-items: flex-start; }
  .detail-summary { grid-template-columns: 1fr; }
  .expense-metrics { gap: 8px; }
  .expense-metrics .subscription-metric-value { font-size: 17px; }
  .renewal-panel .subscription-panel-header { align-items: flex-start; gap: 8px; flex-direction: column; }
}
</style>