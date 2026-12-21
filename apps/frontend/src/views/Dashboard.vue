<template>
  <div class="page-container dashboard" v-loading="busy">
    <header class="toolbar">
      <div>
        <h2>{{ preview ? '企业微信提醒预览' : tasks ? '待处理事项' : '仪表板' }}</h2>
        <small>{{ kit.currentKit?.name }}　·　{{ preview ? '合同续签提醒' : `截至 ${displayDate}` }}</small>
      </div>
      <div class="actions">
        <el-select v-if="home" v-model="year" aria-label="统计年份" style="width:116px" @change="refresh">
          <el-option v-for="y in years" :key="y" :value="y" :label="`${y} 年`" />
        </el-select>
        <el-button :icon="Refresh" :loading="busy" @click="refresh">刷新全部</el-button>
        <el-button v-if="!home" @click="go()">返回仪表板</el-button>
      </div>
    </header>
    <el-alert v-if="failure" :title="failure" type="error" :closable="false" show-icon />
    <template v-else-if="home && stats">
      <section class="panel totals">
        <div><span><el-icon><Document /></el-icon> 合同总额</span><strong>{{ money(stats.summary.totalRevenue) }}</strong><small>{{ stats.contracts.total - stats.contracts.draft - stats.contracts.cancelled }} 份有效合同 · {{ stats.contracts.active }} 份履约中</small></div>
        <div><span><el-icon><Tickets /></el-icon> 已开票</span><strong>{{ money(stats.summary.invoicedAmount) }}</strong><small>{{ stats.invoices.totalCount }} 张有效发票</small></div>
        <div><span><el-icon><Wallet /></el-icon> {{ year === currentYear ? '本年到账' : year + ' 年到账' }}</span><strong class="green">{{ money(stats.summary.paidAmount) }}</strong><small>按到账日 · 含待分配 {{ money(stats.payments.unallocatedAmount) }}</small></div>
        <div><span><el-icon><Clock /></el-icon> 发票待收</span><strong class="red">{{ money(stats.summary.unpaidAmount) }}</strong><small>其中逾期 {{ money(stats.invoices.overdueAmount) }}</small></div>
      </section>
      <nav class="quick">
        <router-link v-for="link in quick" :key="link.path" :to="link.path" class="panel">
          <el-icon class="badge" :class="link.tone"><component :is="link.icon" /></el-icon>{{ link.name }}<el-icon><ArrowRight /></el-icon>
        </router-link>
      </nav>
      <div class="pair">
        <section class="panel">
          <header><h3>开票与到账趋势</h3><div class="legend"><span><i></i>已开票</span><span><i></i>实际到账</span></div></header>
          <div ref="trendEl" class="chart" role="img" aria-label="季度开票与实际到账金额对比"></div>
        </section>
        <section class="panel">
          <header><h3>发票应收账龄</h3><router-link to="/invoices">查看明细 〉</router-link></header>
          <div class="aging">
            <div class="ring" :style="{ background: ring }"><div><b>{{ aging.totalInvoices }} 张</b><small>未结清发票</small></div></div>
            <div class="buckets"><div v-for="(b, i) in aging.summary" :key="b.bucket"><span><i :style="{background: colors[i]}"></i>{{ b.bucketLabel }}</span>{{ money(b.amount) }}</div></div>
          </div>
        </section>
        <section class="panel">
          <header><h3>合同续签提醒 <em>{{ renewals.length }}</em></h3><button @click="go('tasks', 'contract_renewal')">全部提醒 〉</button></header>
          <div v-for="item in renewals.slice(0, 3)" :key="item.id" class="row">
            <div class="date"><b>{{ item.dueDate?.slice(5).replace('-', '.') }}</b><small>{{ countdown(item) }}</small></div>
            <div class="record"><b>{{ item.description }}</b><small>{{ item.customerName }} · {{ item.contractNumber }}</small>
              <small v-if="item.progress">{{ item.progress.receivedCount }} 笔实收 {{ money(item.progress.receivedCents / 100) }}　<span class="amber">发票待收 {{ money(item.progress.outstandingCents / 100) }}</span></small>
            </div>
            <router-link :to="item.actionUrl!">查看合同 〉</router-link>
          </div>
          <el-empty v-if="!renewals.length" description="暂无续签提醒" :image-size="60" />
          <footer><small>按合同到期日提醒。续签情况可写在合同备注里。</small><button @click="go('preview')">企业微信预览 〉</button></footer>
        </section>
        <section class="panel">
          <header><h3>待处理事项</h3><button @click="go('tasks')">查看全部 {{ all.length }} 〉</button></header>
          <div v-for="group in groups" :key="group.key" class="row">
            <el-icon class="badge" :class="group.tone"><component :is="group.icon" /></el-icon>
            <div class="record"><b>{{ group.label }} · {{ group.count }} 项</b>
              <template v-if="group.invoices">
                <div v-for="invoice in group.invoices" :key="invoice.id">
                  {{ invoice.customerName?.trim() || '单位未登记' }}
                  <small>{{ invoice.invoiceNumber || invoice.description }} · {{ money(invoice.amount) }}</small>
                </div>
                <small v-if="group.count > 1">共 {{ group.count }} 张，合计 {{ money(group.amount) }}</small>
              </template>
              <template v-else>
                <div v-if="group.first.receiptContracts?.length">
                  {{ group.first.type === 'payment_unallocated' ? '已分配部分：' : '' }}{{ group.first.receiptContracts[0].customerName }}
                  <template v-if="group.first.receiptContracts.length > 1">等，共 {{ group.first.receiptContracts.length }} 份合同</template>
                  <template v-else> · {{ group.first.contractTitle || group.first.contractNumber }}</template>
                </div>
                <div v-else-if="group.first.receiptContracts">未关联合同</div>
                <div v-else-if="group.first.customerName">{{ group.first.customerName }}</div>
                <small v-if="group.first.contractTitle && !group.first.receiptContracts && group.first.contractTitle !== group.first.description">{{ group.first.contractTitle }}</small>
                <small>{{ group.first.description }}{{ group.first.receiptContracts && group.first.contractNumber ? ' · ' + group.first.contractNumber : '' }}{{ group.count > 1 ? ' 等 · 合计 ' : ' · ' }}{{ money(group.amount) }}</small>
              </template>
            </div>
            <button @click="group.count === 1 ? router.push(group.first.actionUrl!) : go('tasks', group.key)">{{ group.count === 1 ? action[group.first.type] : '查看明细' }} 〉</button>
          </div>
          <el-empty v-if="!groups.length" description="暂无其他待处理事项" :image-size="60" />
        </section>
      </div>
    </template>
    <section v-else-if="tasks" class="panel">
      <header class="filters">
        <nav><button v-for="tab in tabs" :key="tab.key" :aria-pressed="category === tab.key" @click="go('tasks', tab.key)">{{ tab.label }} {{ counts[tab.key] || 0 }}</button></nav>
        <el-input v-model.trim="keyword" clearable placeholder="筛选业务记录" :prefix-icon="Search" style="width:190px" @input="page = 1" />
      </header>
      <el-table :data="visible" row-key="occurrence" empty-text="暂无待处理事项">
        <el-table-column label="事项" min-width="154"><template #default="{ row }"><span class="item"><el-icon class="badge" :class="meta(row).tone"><component :is="meta(row).icon" /></el-icon>{{ row.title }}</span></template></el-table-column>
        <el-table-column label="业务记录" min-width="212">
          <template #default="{ row }">
            <template v-if="row.receiptContracts">
              <div>{{ row.description }}</div>
              <small v-if="!row.receiptContracts.length">未关联合同</small>
              <small v-else-if="row.type === 'payment_unallocated'">已分配部分：</small>
              <div v-for="contract in row.receiptContracts" :key="contract.contractNumber">
                {{ contract.customerName }} · {{ contract.contractNumber }}
                <small>{{ contract.contractTitle }}</small>
              </div>
            </template>
            <template v-else>
              {{ row.description }}{{ row.customerName ? ' · ' + row.customerName : '' }}
              <small v-if="row.contractTitle && row.contractTitle !== row.description">{{ row.contractTitle }}</small>
            </template>
          </template>
        </el-table-column>
        <el-table-column label="日期 / 进度" min-width="138"><template #default="{ row }"><span :class="{red: row.type !== 'payment_unallocated' && row.daysUntilDue < 0}">{{ row.dueDate ? `${row.dueDate} · ${countdown(row)}` : row.type === 'payment_unallocated' ? '未设提醒日期' : row.title }}</span></template></el-table-column>
        <el-table-column label="相关金额（元）" align="right" min-width="132"><template #default="{ row }"><b>{{ money(row.amount) }}</b></template></el-table-column>
        <el-table-column label="操作" width="175" align="center" fixed="right"><template #default="{ row }">
          <el-button type="primary" plain size="small" @click="router.push(row.actionUrl)">{{ action[row.type as ReminderItem['type']] }}</el-button>
          <el-button text size="small" @click="ignore(row)">忽略</el-button>
        </template></el-table-column>
      </el-table>
      <footer><small>共 {{ filtered.length }} 条记录</small><el-pagination v-model:current-page="page" v-model:page-size="size" :page-sizes="[6, 12, 24, 48]" :total="filtered.length" layout="sizes, prev, pager, next" background @size-change="page = 1" /></footer>
    </section>
    <div v-else-if="preview" class="pair preview">
      <section class="panel"><header><h3>推送内容</h3><el-tag>仅预览，不发送</el-tag></header>
        <div class="canvas"><small>合同台账助手</small><div class="panel">
          <h3>合同续签提醒（{{ renewals.length }} 项）</h3><small>{{ kit.currentKit?.name }} · {{ today }}</small>
          <article v-for="item in renewals" :key="item.id">
            <header><b>{{ item.description }}</b><em>{{ countdown(item) }}</em></header>
            <small>{{ item.contractNumber }} · {{ item.customerName }}</small>
            <p>合同金额 <b>{{ money(item.amount) }}</b></p>
            <p v-if="item.progress">实际到账 <b>{{ item.progress.receivedCount }} 笔　{{ money(item.progress.receivedCents / 100) }}</b></p>
            <p v-if="item.progress">发票待收 <b class="red">{{ money(item.progress.outstandingCents / 100) }}</b></p>
          </article>
          <el-empty v-if="!renewals.length" description="暂无续签提醒" />
          <button @click="go('tasks', 'contract_renewal')">查看到期合同 〉</button>
        </div></div>
      </section>
      <div><section class="panel"><h3>到期合同</h3>
        <div v-for="item in renewals" :key="item.id" class="row"><el-icon class="badge"><Document /></el-icon><div class="record"><b>{{ item.description }}</b><small>{{ item.dueDate }} 到期</small></div><router-link :to="item.actionUrl!">打开 〉</router-link></div>
      </section>
      <section class="panel"><h3>本条提醒</h3><p>提醒依据 <b>合同到期日</b></p><p>收款笔数 <b>分配到本合同的已到账流水，按笔去重</b></p><p>发票待收 <b>已开发票的未收余额</b></p><small>续签情况可写在合同备注中，不改变后续收款提醒。</small></section></div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowRight, Calendar, CircleCheck, Clock, Document, Refresh, Search, Tickets, User, Wallet } from '@element-plus/icons-vue'
import * as echarts from 'echarts'
import { reminderApi, type ReminderItem } from '@/api/reminder'
import { statisticsApi, type DashboardData } from '@/api/statistics'
import { useKitStore } from '@/stores/kit'

const router = useRouter()
const route = useRoute()
const kit = useKitStore()
const businessDate = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
const today = ref(businessDate())
const displayDate = computed(() => today.value.replace('-', ' 年 ').replace('-', ' 月 ') + ' 日')
const currentYear = Number(today.value.slice(0, 4))
const year = ref(currentYear)
const years = ref([currentYear])
const tasks = computed(() => route.query.view === 'tasks')
const preview = computed(() => route.query.view === 'preview')
const home = computed(() => !tasks.value && !preview.value)
const stats = ref<DashboardData>()
const aging = ref<{totalInvoices: number; summary: {bucket: string; bucketLabel: string; amount: number; percentage: number}[]}>({ totalInvoices: 0, summary: [] })
const all = ref<ReminderItem[]>([])
const busy = ref(false)
const failure = ref('')
const keyword = ref('')
const page = ref(1)
const size = ref(6)
const quick = [
  { name: '新建客户', path: '/customers/create', icon: User, tone: 'blue' },
  { name: '新建合同', path: '/contracts/create', icon: Document, tone: '' },
  { name: '新建发票', path: '/invoices/create', icon: Tickets, tone: 'gold' },
  { name: '登记收款', path: '/payments/create', icon: Wallet, tone: 'mint' },
]
const labels = [
  { key: 'payment_collection', label: '到期发票', icon: Tickets, tone: 'rose' },
  { key: 'payment_plan', label: '收款期次', icon: Clock, tone: 'rose' },
  { key: 'subscription', label: '订阅', icon: Calendar, tone: '' },
  { key: 'invoice_needed', label: '计划开票', icon: Document, tone: 'blue' },
  { key: 'payment_unallocated', label: '待分配', icon: Wallet, tone: 'gold' },
  { key: 'payment_check', label: '待核对', icon: CircleCheck, tone: 'mint' },
  { key: 'contract_fulfillment', label: '合同到期', icon: Clock, tone: '' },
  { key: 'contract_renewal', label: '续签', icon: Refresh, tone: '' },
]
const tabs = [{key: 'all', label: '全部'}, ...labels]
const action: Record<ReminderItem['type'], string> = {
  payment_collection: '查看发票', payment_plan: '查看合同', subscription: '登记续费', invoice_needed: '去开票',
  payment_unallocated: '分配收款', payment_check: '去核对', contract_fulfillment: '查看合同', contract_renewal: '查看合同',
}
const category = computed(() => tabs.find(t => t.key === route.query.type)?.key || 'all')
const meta = (item: ReminderItem) => labels.find(t => t.key === item.type)!
const matching = computed(() => all.value.filter(item =>
  [item.title, item.description, item.contractNumber, item.contractTitle, item.customerName, item.dueDate].join(' ').toLowerCase().includes(keyword.value.toLowerCase()) ||
  item.receiptContracts?.some(c => [c.customerName, c.contractNumber, c.contractTitle].join(' ').toLowerCase().includes(keyword.value.toLowerCase()))))
const counts = computed(() => {
  const result: Record<string, number> = { all: matching.value.length }
  for (const item of matching.value) result[item.type] = (result[item.type] || 0) + 1
  return result
})
const filtered = computed(() => matching.value.filter(item => category.value === 'all' || item.type === category.value))
const visible = computed(() => filtered.value.slice((page.value - 1) * size.value, page.value * size.value))
const renewals = computed(() => all.value.filter(row => row.type === 'contract_renewal'))
const groups = computed(() => labels.filter(t => t.key !== 'contract_renewal').map(t => {
  const rows = all.value.filter(row => row.type === t.key)
  const amount = rows.some(row => row.amount == null) ? undefined : rows.reduce((sum, row) => sum + Math.round((row.amount || 0) * 100), 0) / 100
  const invoices = t.key === 'payment_collection' ? rows.slice(0, 2) : undefined
  return { ...t, count: rows.length, first: rows[0], amount, invoices }
}).filter(group => group.count))
const currency = new Intl.NumberFormat('zh-CN', {style: 'currency', currency: 'CNY'})
const money = (value?: number) => value == null ? '—' : currency.format(value)
function countdown(item: ReminderItem) {
  const days = item.daysUntilDue ?? 0
  if (item.type === 'payment_unallocated') return '提醒日'
  return days < 0 ? `逾期 ${-days} 天` : days ? `剩 ${days} 天` : '今天'
}
function go(view?: string, type?: string) {
  router.push({ path: '/dashboard', query: { view, type, year: year.value } })
}
const colors = ['#543bf5', '#3287db', '#17a592', '#e09b30', '#d45461']
const ring = computed(() => {
  if (!aging.value.totalInvoices) return '#edf0f6'
  let start = 0
  return `conic-gradient(${aging.value.summary.map((bucket, i) => {
    const from = start
    start += bucket.percentage
    return `${colors[i]} ${from}% ${start}%`
  }).join(',')})`
})
const trendEl = ref<HTMLElement>()
let chart: echarts.ECharts | undefined
const chartSize = new ResizeObserver(() => chart?.resize())
function drawTrend(rows: { revenue: number; payments: number }[]) {
  if (!trendEl.value) return
  chart = echarts.init(trendEl.value)
  chartSize.observe(trendEl.value)
  const series = (['revenue', 'payments'] as const).map((key, index) => {
    const data = [0, 0, 0, 0]
    rows.forEach((month, i) => { data[Math.floor(i / 3)] += Math.round(month[key] * 100) })
    return { name: index ? '实际到账' : '已开票', type: 'bar', data: data.map(n => n / 100), barMaxWidth: 24, itemStyle: {borderRadius: [4,4,0,0]} }
  })
  chart.setOption({ color: ['#543bf5', '#009579'], tooltip: {trigger: 'axis'}, grid: {left: 4, right: 8, top: 22, bottom: 6, containLabel: true},
    xAxis: {type: 'category', data: ['第一季度','第二季度','第三季度','第四季度'], axisTick: {show:false}, axisLine: {lineStyle: {color:'#dde2ec'}}, axisLabel:{color:'#65718a'}},
    yAxis: {type: 'value', splitLine:{lineStyle:{type:'dashed',color:'#e7ebf3'}}, axisLabel:{formatter:(n: number) => n >= 10000 ? `${n / 10000}万` : n}}, series })
}
let version = 0
async function refresh() {
  const request = ++version
  failure.value = ''
  busy.value = true
  chartSize.disconnect()
  chart?.dispose()
  chart = undefined
  try {
    if (!kit.currentKitId) throw new Error('请选择套账')
    if (preview.value) {
      const result = await reminderApi.previewRenewals()
      if (request !== version) return
      if (!result.success || !result.data) throw new Error(result.message || '预览加载失败')
      today.value = result.data.date
      all.value = result.data.items
      return
    }
    const y = year.value
    const [dashboard, available, agingResult, trend] = await Promise.all([
      statisticsApi.refreshDashboardStats(y), statisticsApi.getAvailableYears(), statisticsApi.getAgingAnalysis(y), statisticsApi.getMonthlyRevenueTrend(y),
    ])
    if (request !== version) return
    if (!dashboard.success || !dashboard.data || !available.success || !available.data || !agingResult.success || !agingResult.data || !trend.success || !trend.data) throw new Error('统计数据加载失败')
    const result = await reminderApi.getAllReminders()
    if (request !== version) return
    if (!result.success || !result.data) throw new Error(result.message || '提醒加载失败')
    today.value = businessDate()
    all.value = result.data.items
    page.value = Math.min(page.value, Math.ceil(filtered.value.length / size.value) || 1)
    stats.value = dashboard.data
    years.value = available.data
    aging.value = agingResult.data
    await nextTick()
    if (request === version && home.value) drawTrend(trend.data)
  } catch (error) {
    if (request === version) failure.value = error instanceof Error ? error.message : '刷新失败，请重试'
  } finally {
    if (request === version) busy.value = false
  }
}
async function ignore(row: ReminderItem) {
  const id = kit.currentKitId
  try {
    await ElMessageBox.confirm(`忽略“${row.title} · ${row.description}”？此套账将不再显示本次提醒，不改变业务记录。`, '忽略提醒', {confirmButtonText: '忽略', cancelButtonText: '取消'})
    if (kit.currentKitId !== id) return
    const result = await reminderApi.markAsHandled(row.id, row.type, row.occurrence)
    if (kit.currentKitId !== id) return
    if (result.success) ElMessage.success('已忽略此提醒')
    else ElMessage.error(result.message || '忽略失败')
    await refresh()
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error('忽略失败，请重试')
  }
}
watch(() => route.query.type, () => { page.value = 1 })
watch([() => kit.currentKitId, () => route.query.view], ([id], [previous]) => {
  if (id !== previous) { year.value = currentYear; years.value = [currentYear] }
  keyword.value = ''
  all.value = []
  stats.value = undefined
  page.value = 1
  refresh()
})
onMounted(() => {
  if (/^[1-9]\d{3}$/.test(String(route.query.year))) year.value = Number(route.query.year)
  refresh()
})
onUnmounted(() => {
  version++
  chartSize.disconnect()
  chart?.dispose()
})
</script>

<style scoped>
.dashboard { --accent: var(--color-primary); --line: var(--color-border-base); --muted: var(--color-text-secondary); }
header,footer,.row,.actions,.legend,.item,.buckets>div,article p,.preview p{display:flex;align-items:center;justify-content:space-between;gap:12px}
header,footer{flex-wrap:wrap}.toolbar{margin-bottom:24px}.actions{flex-wrap:wrap}.actions .el-button{margin:0}
h2, h3, p { margin: 0; }
h2 { font-size: 26px; line-height: 1.4; margin-bottom: 6px; }
h3 { font-size: 17px; }
small { display: block; color: var(--muted); font-size: 12px; line-height: 1.65; }
.toolbar small { font-size: 14px; line-height: 1.5; }
a,button:not(.el-button){color:var(--accent);font:inherit;font-size:13px;font-weight:600;cursor:pointer;text-decoration:none}button:not(.el-button){border:0;background:none;padding:7px 0}a:hover,button:not(.el-button):hover{text-decoration:underline}
.panel{min-width:0;background:white;border:1px solid var(--line);border-radius:14px;padding:22px 24px;box-shadow:0 2px 5px #18245104}
.totals,.quick,.pair{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:18px;margin-bottom:18px}.pair{grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch}
.totals { overflow: hidden; gap: 0; padding: 0; }
.totals > div { min-width: 0; padding: 21px 23px 19px; position: relative; }
.totals > div:first-child { background: linear-gradient(110deg, #faf9ff, #f2efff); color: #302658; isolation: isolate; }
.totals > div:first-child::after {
  content: '';
  position: absolute;
  inset: auto 0 0 23%;
  height: 34%;
  z-index: -1;
  opacity: .6;
  background: url('/ledger-wave.svg') bottom right / 100% 100% no-repeat;
}
.totals > div:first-child span { color: var(--accent); }
.totals > div + div::before { content: ''; position: absolute; left: 0; top: 22px; bottom: 22px; border-left: 1px solid var(--line); }
.totals span, .legend span, .buckets span, .quick a { display: flex; align-items: center; gap: 8px; }
.totals span, .legend, .preview p { color: #53627a; font-size: 13px; }
.totals strong { display: block; font-size: clamp(18px, 1.8vw, 26px); line-height: 1.28; letter-spacing: -.5px; overflow-wrap: anywhere; margin: 10px 0 8px; }
.red { color: var(--color-danger); }
.green { color: var(--color-success); }
.amber { color: #985b09; }
.quick a{padding:14px 18px;gap:14px;color:inherit}.quick a:hover{border-color:#b6adff;text-decoration:none}.quick a>:last-child{margin-left:auto;color:var(--muted)}
.badge,em,.date{color:var(--accent);background:#f1eeff;border-radius:9px}.badge{width:34px;height:34px;font-size:17px;flex:none}.mint{background:#e6f8f2;color:#007a61}.blue{background:#eaf3ff;color:#2865b0}.gold{background:#fff5df;color:#a35b00}.rose{background:#ffedf0;color:#c63442}em{font-weight:600;padding:5px 9px;margin-left:8px;font-style:normal;font-size:12px}
.chart,.aging{height:186px;margin-top:10px}.aging{display:flex;align-items:center;justify-content:space-between;gap:26px}.ring{width:min(36%,148px);aspect-ratio:1;border-radius:50%;display:grid;place-items:center}.ring>div{width:79%;height:79%;display:flex;justify-content:center;align-items:center;flex-direction:column;background:white;border-radius:50%;font-size:20px}.buckets{flex:1;font-size:13px}.buckets>div{padding:7px 0}.buckets span,.legend{font-size:12px}i:not(.el-icon){width:8px;height:8px;border-radius:100%;background:var(--accent)}.legend span+span i{background:#009579}
.row{padding:16px 0;min-height:73px}.row+.row,article{border-top:1px solid var(--line)}.record{flex:1;min-width:0;overflow-wrap:anywhere}.record b{display:block;margin-bottom:4px}.date{text-align:center;padding:10px 14px;background:#f7f6ff;border:1px solid #e7e2ff;font-size:16px}.date small{margin-top:3px}footer{margin-top:16px;overflow:auto}
.filters{margin-bottom:18px}.filters nav{display:flex;flex-wrap:wrap;padding:3px;background:#f2f5f9;border-radius:8px}.filters button{padding:8px 10px;color:#56637a;font-weight:500}.filters button[aria-pressed=true]{background:white;color:var(--accent);border-radius:6px;box-shadow:0 1px 4px #20305416}.item{justify-content:flex-start;gap:8px}.el-table{--el-table-header-bg-color:#f6f8fc;--el-table-border-color:var(--line);--el-table-text-color:#1a2e48}.el-table :deep(td){padding:21px 0}
.preview{grid-template-columns:1.35fr 1fr}.preview .panel+.panel{margin-top:18px}.canvas{padding:36px;background:#f3f5fa;border-radius:12px;margin-top:20px}.canvas .panel{margin-top:12px}.preview small{margin:8px 0 14px}.preview p{margin:24px 0}.preview p b{color:#15283f;text-align:right}.preview p b.red{color:#c63442}article{padding-top:18px;overflow-wrap:anywhere}
@media(max-width:1100px){.totals,.quick{grid-template-columns:repeat(2,minmax(0,1fr))}.pair{grid-template-columns:minmax(0,1fr)}}
@media(max-width:600px){.panel,.totals>div{padding:14px}.totals{padding:0}.totals strong{font-size:16px}.quick,.pair{gap:10px}.quick a{padding:10px;gap:6px}.aging{gap:10px}.buckets>div{gap:4px;font-size:11px}.ring>div{font-size:14px}.row{flex-wrap:wrap}.canvas{padding:10px}.toolbar h2{font-size:22px}.date{padding:6px}.record{min-width:110px}}
</style>
