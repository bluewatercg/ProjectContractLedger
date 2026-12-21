<template>
  <article class="contract-card" @click="emit('view', contract.id)">
    <div class="line">
      <router-link
        class="title clip"
        :title="contract.title"
        :to="`/contracts/${contract.id}`"
        @click.stop
        >{{ contract.title }}</router-link
      >
      <el-tag round size="small" :type="getStatusType(state)">{{
        getStatusText(state)
      }}</el-tag>
    </div>
    <div class="line context">
      <span class="clip" :title="context">{{ context }}</span
      ><span>{{ contract.contract_number }}</span>
    </div>
    <div class="line meta">
      <span class="clip" :title="contract.project_owner || '未填写'"
        ><el-icon><User /></el-icon>
        {{ contract.project_owner || '负责人未填写' }}</span
      >
      <span :class="{ red: state === 'expired' }"
        ><el-icon><Calendar /></el-icon>
        {{ contract.end_date || '未设置到期日' }}</span
      >
    </div>
    <section>
      <div class="line">
        <span>合同金额</span><strong>{{ money(contract.total_amount) }}</strong>
      </div>
      <div class="line amounts">
        <span
          >已开票 <b>{{ money(contract.invoicedAmount) }}</b> · {{ billingRate }}%</span
        ><span
          >待开票 <b>{{ money(contract.uninvoicedAmount) }}</b></span
        >
      </div>
      <div class="track" :title="`开票率 ${billingRate}%`">
        <div :style="{ width: billingRate + '%' }"></div>
      </div>
    </section>
    <div class="line caption">
      <b
        ><el-icon><Wallet /></el-icon> 发票回款</b
      >
      <span
        >{{ bills.length }} 张票 · {{ contract.receiptCount ?? receiptCount }} 笔到账</span
      >
      <span class="rate"
        >开票回款率 <b>{{ contract.invoicedAmount ? rate + '%' : '—' }}</b></span
      >
    </div>
    <div
      v-if="bills.length"
      class="tiles"
      :class="{ grouped: groups.length }"
      :style="{
        gridTemplateColumns: `repeat(${visible.length}, minmax(0,1fr))`,
      }"
    >
      <button
        v-for="(bill, tileIndex) in visible"
        :key="bill.id"
        type="button"
        class="tile"
        :class="[bill.tone, { linked: bill.key && bill.key === highlighted }]"
        @mouseenter="highlighted = bill.key"
        @mouseleave="highlighted = null"
        @focus="highlighted = bill.key"
        @blur="highlighted = null"
        :title="
          bill.invoice_number +
          ' · 已收 ' +
          money(bill.paidAmount) +
          ' · 待收 ' +
          money(bill.unpaidAmount)
        "
        @click.stop="showReceipts(bill.id)"
      >
        <span class="ring">
          <svg
            viewBox="0 0 44 44"
            aria-hidden="true"
            fill="none"
            stroke-width="4"
          >
            <circle
              cx="22"
              cy="22"
              r="19"
              stroke="currentColor"
              opacity=".15"
            />
            <circle
              v-for="(arc, index) in bill.arcs"
              :key="index"
              cx="22"
              cy="22"
              r="19"
              transform="rotate(-90 22 22)"
              pathLength="100"
              stroke="currentColor"
              :opacity="index % 2 ? 0.55 : 1"
              :stroke-dasharray="`${arc.length} 100`"
              :stroke-dashoffset="-arc.offset"
            />
            <path
              v-if="bill.tone === 'green'"
              d="M13 22l6 6 12-13"
              stroke="currentColor"
              stroke-linecap="round"
              stroke-width="3"
            />
          </svg>
          <template v-if="bill.tone !== 'green'">{{ bill.percent }}%</template>
        </span>
        <span class="index">发票 {{ bill.number }}</span>
        <b>{{ money(bill.total_amount) }}</b>
        <span
          v-if="
            !groups.some(
              (g) =>
                g.start <= tileIndex + 1 && g.start + g.size > tileIndex + 1
            )
          "
          class="note"
          >{{ bill.label }}</span
        >
      </button>
      <span
        v-for="group in groups"
        :key="group.start"
        class="merged"
        :style="{
          left: `${(100 * (group.start - 1)) / visible.length}%`,
          width: `${(100 * group.size) / visible.length}%`,
        }"
        >{{
          group.complete ? `同流水 ${money(group.amount)}` : '同流水 · 详见明细'
        }}</span
      >
    </div>
    <div v-else class="empty">暂无正式发票</div>
    <div class="line amounts sum">
      <span
        >合同已收 <b>{{ money(contract.paidAmount) }}</b></span
      >
      <span
        >发票待收
        <b :class="canCollect ? 'red' : 'green'">{{
          money(contract.unpaidAmount)
        }}</b></span
      >
    </div>
    <div
      v-if="contract.overpaidAmount || contract.badDebtAmount"
      class="amounts line"
    >
      <span v-if="contract.overpaidAmount"
        >超收 {{ money(contract.overpaidAmount) }}</span
      >
      <span v-if="contract.badDebtAmount"
        >坏账 {{ money(contract.badDebtAmount) }}</span
      >
    </div>
    <footer @click.stop>
      <el-button text :icon="Edit" @click="emit('edit', contract.id)"
        >编辑</el-button
      >
      <ContractRenewalButton :contract="contract" text />
      <el-button
        text
        class="remove"
        :icon="Delete"
        aria-label="删除合同"
        title="删除合同"
        @click="emit('delete', contract.id)"
      />
      <div class="primary-actions">
        <el-button v-if="bills.length" text @click="showReceipts()">{{
          bills.length > visible.length ? `全部 ${bills.length} 张` : '收款明细'
        }}</el-button>
        <el-button
          v-if="canInvoice"
          :type="canCollect ? 'default' : 'primary'"
          @click="emit('invoice', contract.id)"
          >去开票</el-button
        >
        <el-button
          v-if="canCollect"
          type="primary"
          @click="emit('payment', contract.id)"
          >去收款</el-button
        >
        <el-button
          text
          @click="emit('view', contract.id)"
          >详情</el-button
        >
      </div>
    </footer>
  </article>
  <el-drawer
    v-if="open"
    v-model="open"
    title="收款明细"
    size="min(510px, 100vw)"
    @opened="locateReceipt"
    append-to-body
  >
    <h3>{{ contractLabel(contract) }}</h3>
    <p>{{ context }}</p>
    <div class="line sum amounts">
      <span>合同已收 {{ money(contract.paidAmount) }}</span
      ><span>发票待收 {{ money(contract.unpaidAmount) }}</span>
    </div>
    <p v-if="!identified" class="hint">
      部分流水信息不全，按实际收款记录计数。
    </p>
    <section
      v-for="group in receiptGroups"
      :key="group.id"
      class="detail"
      :class="{ selected: group.selected }"
      :id="`receipts-${contract.id}-${group.id}`"
    >
      <div class="line amounts">
        <b>{{ group.title }}</b
        ><el-tag size="small" :type="group.merged ? 'success' : 'info'">{{
          group.label
        }}</el-tag>
      </div>
      <div v-for="bill in group.items" :key="bill.id" class="line allocation">
        <router-link :to="`/invoices/${bill.id}`"
          >发票 {{ bill.number }} · {{ bill.invoice_number }}</router-link
        >
        <b>票面 {{ money(bill.total_amount) }}</b>
      </div>
      <div v-for="r in group.entries" :key="r.id" class="line receipt">
        <span
          >{{ r.payment_date?.slice(0, 10) || '日期未填' }}　{{
            r.reference_number || '未填流水号'
          }}</span
        >
        <b>{{ money(r.amount) }}</b>
      </div>
      <p v-if="!group.entries.length">
        {{ group.first.paidAmount ? '未取得到账明细' : '暂无到账记录' }}
      </p>
      <div v-if="!group.merged" class="line amounts">
        <span>已收 {{ money(group.first.paidAmount) }}</span>
        <span :class="group.first.tone">{{
          group.first.overpaidAmount
            ? '超收 ' + money(group.first.overpaidAmount)
            : '待收 ' + money(group.first.unpaidAmount)
        }}</span>
      </div>
    </section>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { Calendar, Delete, Edit, User, Wallet } from '@element-plus/icons-vue'
import type { Contract, Customer } from '@/api/types'
import { getStatusType, getStatusText } from '@/utils/contract-status'
import { contractLabel, customerName } from '@/views/contracts/labels'
import ContractRenewalButton from '@/components/ContractRenewalButton.vue'

const props = defineProps<{ contract: Contract; customer?: Customer; kitName?: string }>()
const emit = defineEmits<{
  view: [id: number]
  edit: [id: number]
  invoice: [id: number]
  payment: [id: number]
  delete: [id: number]
}>()
const state = computed(
  () => props.contract.lifecycle_status || props.contract.status
)
const canCollect = computed(
  () =>
    (props.contract.unpaidAmount ?? 0) > 0 &&
    (props.contract.invoicedAmount ?? 0) > 0
)
const canInvoice = computed(
  () =>
    props.contract.status === 'active' &&
    (props.contract.uninvoicedAmount ?? 0) > 0
)
const open = ref(false)
const selectedId = ref<number>()
const highlighted = ref<string | null>(null)
function showReceipts(id?: number) {
  selectedId.value = id
  open.value = true
}
function locateReceipt() {
  const group = receiptGroups.value.find((item) => item.selected)
  if (group)
    document
      .getElementById(`receipts-${props.contract.id}-${group.id}`)
      ?.scrollIntoView({ block: 'nearest' })
}
const context = computed(() =>
  [
    customerName(props.contract, props.customer) || '客户未填写',
    props.contract.businessCategory?.name,
    props.kitName,
  ]
    .filter(Boolean)
    .join(' · ')
)
const currency = new Intl.NumberFormat('zh-CN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const money = (v = 0) => `¥${currency.format(v)}`
const cents = (v: number) => Math.round(Number(v) * 100)
function pct(v = 0, total = 0) {
  if (total <= 0 || v <= 0) return 0
  if (cents(v) >= cents(total)) return 100
  return Math.min(99.9, Math.max(0.1, Math.round((v / total) * 1000) / 10))
}
const billingRate = computed(() =>
  pct(props.contract.invoicedAmount, props.contract.total_amount)
)
const rate = computed(() =>
  pct(
    (props.contract.invoicePaidAmount ?? props.contract.paidAmount ?? 0) - (props.contract.overpaidAmount || 0),
    props.contract.invoicedAmount
  )
)
const groupedBills = computed(() => {
  const source = new Map(props.contract.invoices?.map((inv) => [inv.id, inv]))
  const rows = (props.contract.invoiceStats || []).map((inv, index) => {
    const receipts = (source.get(inv.id)?.payments || [])
      .filter((p) => p.status === 'completed' && Number(p.amount) > 0)
      .sort(
        (a, b) =>
          (a.payment_date || '').localeCompare(b.payment_date || '') ||
          a.id - b.id
      )
    const single = receipts.length === 1 ? receipts[0] : undefined
    const key =
      single?.id &&
      cents(single.amount) === cents(inv.paidAmount) &&
      !inv.unpaidAmount &&
      !inv.overpaidAmount &&
      cents(inv.paidAmount) === cents(inv.total_amount)
        ? 'PAY-' + single.id
        : ''
    const tone = inv.overpaidAmount
      ? 'purple'
      : inv.status === 'bad_debt'
      ? 'gray'
      : cents(inv.paidAmount) >= cents(inv.total_amount)
      ? 'green'
      : inv.paidAmount
      ? 'orange'
      : 'red'
    const label = inv.overpaidAmount
      ? '超收'
      : tone === 'gray'
      ? '坏账'
      : tone === 'green'
      ? '已收齐'
      : inv.paidAmount
      ? '部分收款'
      : '未收款'
    let offset = 0
    const arcs = (
      receipts.length ? receipts.map((p) => p.amount) : [inv.paidAmount]
    ).map((amount) => {
      const size = Math.min(
        100 - offset,
        inv.total_amount > 0
          ? (100 * cents(amount)) / cents(inv.total_amount)
          : 0
      )
      const arc = {
        offset,
        length: receipts.length > 1 ? Math.max(size * 0.75, size - 1.2) : size,
      }
      offset += size
      return arc
    })
    return {
      ...inv,
      receipts,
      key,
      tone,
      arcs,
      number: String(index + 1).padStart(2, '0'),
      percent: pct(inv.paidAmount, inv.total_amount),
      label: receipts.length > 1 ? `${receipts.length} 笔 · ${label}` : label,
    }
  })
  const grouped = new Map<string, typeof rows>()
  for (const row of rows) {
    const key = row.key || `invoice-${row.id}`
    const group = grouped.get(key) || []
    group.push(row)
    grouped.set(key, group)
  }
  return Array.from(grouped.values())
})
const bills = computed(() => groupedBills.value.flat())
const receiptGroups = computed(() =>
  groupedBills.value.map((items) => {
    const first = items[0]
    const merged = items.length > 1
    const amount =
      items.reduce((n, bill) => n + cents(bill.paidAmount), 0) / 100
    const entries = merged ? [{ ...first.receipts[0], amount }] : first.receipts
    const title = `发票 ${items.map((item) => item.number).join('、')}`
    return {
      id: first.id,
      items,
      first,
      merged,
      amount,
      entries,
      title,
      selected: items.some((item) => item.id === selectedId.value),
      label: merged ? '同流水合并到账' : first.label,
    }
  })
)
const identified = computed(() =>
  bills.value.every(
    (b) =>
      (!b.paidAmount || b.receipts.length > 0) &&
      b.receipts.every(
        (r) =>
          r.id && r.payment_date && r.payment_method
      )
  )
)
const receiptCount = computed(() =>
  new Set(bills.value.flatMap(bill => bill.receipts.map(row => row.id))).size
)
const visible = computed(() => {
  const longest = Math.max(
    0,
    ...bills.value.map((b) => money(b.total_amount).length)
  )
  return bills.value.slice(0, longest > 16 ? 1 : longest > 11 ? 2 : 4)
})
const groups = computed(() =>
  receiptGroups.value.flatMap((group) => {
    if (!group.merged) return []
    const index = visible.value.findIndex((bill) => bill.id === group.id)
    if (index < 0) return []
    return [
      {
        start: index + 1,
        size: Math.min(group.items.length, visible.value.length - index),
        amount: group.amount,
        complete: index + group.items.length <= visible.value.length,
      },
    ]
  })
)
</script>
<style scoped>
.contract-card {
  min-width: 0;
  background: var(--color-bg-container);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border-base);
  border-radius: 13px;
  padding: 14px 15px 10px;
  cursor: pointer;
  font: 13px/1.45 Arial, 'Noto Sans SC', 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums;
  container-type: inline-size;
  display:flex;
  flex-direction:column;
  overflow-wrap:anywhere;
}
.contract-card:hover,
.contract-card:focus-within {
  border-color: var(--color-primary-lighter);
  box-shadow: 0 4px 15px #213a6210;
}
.line,
footer,
.primary-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.clip {
  overflow-wrap: anywhere;
  min-width: 0;
}
.title {
  font-size: 17px;
  line-height: 25px;
  text-decoration: none;
  font-weight: 650;
}
.title,
b,
strong {
  color: var(--color-text-primary);
}
.title:hover {
  color: var(--color-primary);
}
.context {
  margin: 4px 0 8px;
}
.line > span:last-child {
  min-width: 0; overflow-wrap: anywhere;
}
.el-icon {
  vertical-align: -2px;
  font-size: 15px;
}
section {
  margin: 11px 0;
  padding: 9px 12px;
  border-radius: 9px;
  background: var(--color-bg-hover);
}
strong {
  font-size: 21px;
}
.amounts {
  flex-wrap: wrap;
  font-variant-numeric: tabular-nums;
}
.amounts span,
.amounts b {
  overflow-wrap: anywhere; max-width: 100%;
}
.amounts b {
  font-size: 14px;
}
section .amounts {
  margin: 4px 0 7px;
}
.track {
  height: 5px;
  background: var(--color-border-base);
  border-radius: 5px;
  overflow: hidden;
}
.track div {
  height: 100%;
  background: var(--color-primary);
}
.caption {
  flex-wrap: wrap;
  font-size: 12px;
}
.caption > b {
  font-size: 14px;
}
.rate {
  margin-left: auto;
}
.tiles,
.empty {
  display: grid;
  min-height: 110px;
  position: relative;
  margin: 8px 0 3px;
}
.empty {
  min-height:45px;
  place-items: center;
}
.tiles.grouped { padding-bottom:46px; }
.tile {
  background: none;
  border: 0;
  padding: 0;
  display: flex;
  align-items: center;
  flex-direction: column;
  cursor: pointer;
  font: 12px/19px Arial, 'Noto Sans SC', sans-serif;
  grid-row: 1;
  min-width: 0;
}
.tile.linked,
.tile:hover {
  background: var(--color-bg-hover);
  border-radius: 8px;
}
.tile b {
  overflow-wrap: anywhere; max-width: 100%;
  font-size: clamp(11px, 3.45cqw, 14px);
}
.index {
  color: var(--color-text-secondary);
}
.ring {
  width: 42px;
  height: 42px;
  display: grid;
  min-height:45px;
  place-items: center;
  position: relative;
  font-weight: 600;
}
.ring svg {
  width: 100%;
  position: absolute;
  inset: 0;
}
.green {
  color: #007a60;
}
.red {
  color: #c43840;
}
.orange {
  color: #ad5900;
}
.gray {
  color: #5e6e84;
}
.purple {
  color: #5638ce;
}
.note,
.merged {
  margin-top: 6px;
  font-size: 12px;
}
.merged {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  text-align: center;
  color: #00765b;
  background: #e7f8f1;
  align-self: end;
  line-height: 20px;
  margin-bottom: 9px;
  border-radius: 6px;
  pointer-events: none;
  overflow-wrap: anywhere;
}
.merged:before {
  content: '';
  position: absolute;
  top: -6px;
  left: 24%;
  right: 24%;
  height: 5px;
  border: 1px solid #52ad95;
  border-top: none;
}
.sum {
  padding: 9px 0;
  border-top: 1px dashed var(--color-border-base);
  border-bottom: 1px solid var(--color-border-light);
}
.sum b {
  font-size: 16px;
}
footer {
  margin-top:auto;
  padding-top: 8px;
  flex-wrap: wrap;
  cursor: default;
}
.primary-actions {
  margin-left: auto;
  flex-wrap:wrap;
}
footer :deep(.el-button) {
  padding: 0 8px;
  margin: 0;
  font-size: 13px;
}
.hint {
  color: var(--color-text-secondary);
  font-size: 13px;
}
.selected {
  outline: 1px solid var(--color-primary-lighter);
}
.allocation {
  padding: 10px 0;
  border-bottom: 1px solid var(--color-border-light);
}
.allocation b {
  overflow-wrap: anywhere; max-width: 100%;
}
.detail {
  font-size: 14px;
}
.detail a {
  overflow-wrap: anywhere;
}
.receipt {
  padding: 8px 0;
  overflow-wrap: anywhere;
}
.receipt b {
  overflow-wrap: anywhere; max-width: 100%;
}
@container (max-width:330px) {
  .tile {
    font-size: 11px;
  }
  .note {
    font-size: 11px;
  }
  .primary-actions {
    gap: 2px;
  }
  footer :deep(.el-button) {
    padding: 0 5px;
  }
  .amounts b {
    font-size: 13px;
  }
}
</style>
