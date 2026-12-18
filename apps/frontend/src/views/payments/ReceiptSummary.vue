<template>
  <div class="table-container summary">
    <div>{{ label || '到账金额' }}<strong>{{ money(amount || 0) }}</strong></div>
    <div>已分配到合同<strong class="allocated">{{ money(totals.allocated) }}</strong></div>
    <div>其中已关联发票<strong>{{ money(totals.invoiced) }}</strong></div>
    <div aria-live="polite">{{ totals.remaining < 0 ? '超出到账金额' : '待分配' }}
      <strong :class="totals.remaining < 0 ? 'over' : 'balance'">{{ money(Math.abs(totals.remaining)) }}</strong>
    </div>
  </div>
</template>

<script setup lang="ts">
import { money, type allocationTotals } from './receipt'

defineProps<{ amount: number; totals: ReturnType<typeof allocationTotals>; label?: string }>()
</script>

<style scoped>
.summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin-bottom: 20px; }
.summary div { padding: 20px; font-size: 14px; color: var(--color-text-secondary); }
.summary div:first-child { background: #f4f2ff; color: #543bf5; }
.summary strong { display: block; font-size: 21px; color: var(--color-text-primary); font-variant-numeric: tabular-nums; margin-top: 10px; overflow-wrap: anywhere; }
.summary .allocated { color: #047857; }
.summary .balance { color: #985c08; }
.summary .over { color: #bf3030; }
@media (max-width: 900px) {
  .summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .summary div { padding: 12px; }
  .summary strong { font-size: 17px; }
}
</style>
