<template>
  <div class="summary">
    <div>{{ label || '到账金额' }}<strong>{{ money(amount || 0) }}</strong><small><slot name="receipt" /></small></div>
    <div>已分配到合同<strong class="allocated">{{ money(totals.allocated) }}</strong><small><slot name="contracts" /></small></div>
    <div>其中已关联发票<strong>{{ money(totals.invoiced) }}</strong><small><slot name="bills" /></small></div>
    <div aria-live="polite">{{ totals.remaining < 0 ? '超出到账金额' : '待分配' }}
      <strong :class="totals.remaining < 0 ? 'over' : 'balance'">{{ money(Math.abs(totals.remaining)) }}</strong><small><slot name="reminder" /></small>
    </div>
  </div>
</template>

<script setup lang="ts">
import { money, type allocationTotals } from './receipt'

defineProps<{ amount: number; totals: ReturnType<typeof allocationTotals>; label?: string }>()
</script>

<style scoped>
.summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin-bottom: 18px; overflow: hidden; background: white; border: 1px solid var(--color-border-base); border-radius: 14px; }
.summary div { padding: 19px 22px; font-size: 14px; color: var(--color-text-secondary); overflow-wrap: anywhere; position: relative; }
.summary div:first-child { background: radial-gradient(ellipse at 70% -30%, #f6f5ff 68%, #eeeaff 69%, white 96%); color: var(--color-primary); }
.summary div + div::before { content: ''; position: absolute; inset: 20px auto 20px 0; border-left: 1px solid var(--color-border-base); }
strong { display: block; font-size: clamp(18px, 1.65vw, 24px); color: var(--color-text-primary); font-variant-numeric: tabular-nums; margin: 8px 0; }
small { color: var(--color-text-secondary); font-size: 13px; }
.allocated { color: #008969; }
.balance { color: #a96107; }
.over { color: #d13d40; }
@media (max-width: 1020px) {
  .summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .summary div { padding: 12px; }
}
</style>
