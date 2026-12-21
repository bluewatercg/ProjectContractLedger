<template>
  <div class="report-dates">
    <div class="presets" role="group" aria-label="快捷日期">
      <button v-for="preset in presets" :key="preset" type="button"
        :aria-pressed="preset === active" @click="emit('pick', reportPeriod(preset))">{{ preset }}</button>
    </div>
    <label>{{ label }}
      <el-date-picker :model-value="dates" type="daterange" range-separator="至" value-format="YYYY-MM-DD"
        start-placeholder="开始日期" end-placeholder="结束日期" @update:model-value="emit('change', $event)" />
    </label>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { presets, reportPeriod, reportRange, type ReportPeriod } from './period'

const props = defineProps<{ label: string; dates: ReportPeriod['dates'] }>()
const emit = defineEmits<{ pick: [value: ReportPeriod]; change: [dates: ReportPeriod['dates']] }>()
const active = computed(() => presets.find(preset => {
  const range = reportRange(preset)
  return range?.[0] === props.dates?.[0] && range?.[1] === props.dates?.[1]
}))
</script>

<style scoped>
.report-dates, label, .presets { display: flex; align-items: center; flex-wrap: wrap; }
.report-dates, label { gap: 10px; min-width: 0; }
.report-dates label :deep(.el-date-editor.el-range-editor) { width: 264px; max-width: 100%; box-sizing: border-box; }
.presets { border-radius: 8px; background: var(--color-bg-page); padding: 3px; }
button { border: 0; background: transparent; border-radius: 6px; padding: 6px 8px; cursor: pointer; font: inherit; color: var(--color-text-secondary); }
button:hover { color: var(--color-primary); }
button[aria-pressed=true] { color: var(--color-primary); background: white; font-weight: 600; box-shadow: 0 1px 4px #20305416; }
</style>
