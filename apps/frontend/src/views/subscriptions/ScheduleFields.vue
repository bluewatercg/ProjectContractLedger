<template>
  <el-form-item label="续费周期" prop="renewal_period_value" :rules="[{ required: true, message: '请输入续费周期' }]">
    <div class="period">
      <el-input-number v-model="fields.renewal_period_value" aria-label="续费周期数值" :controls="false" :min="1" :precision="0" />
      <el-select v-model="fields.renewal_period_unit" aria-label="续费周期单位">
        <el-option label="天" value="day" />
        <el-option label="月" value="month" />
        <el-option label="年" value="year" />
      </el-select>
    </div>
  </el-form-item>
  <el-form-item :label="previous ? '新到期日（可修改）' : '当前到期日'" prop="current_expiry_date" :rules="expiryRules">
    <el-date-picker v-model="fields.current_expiry_date" value-format="YYYY-MM-DD" type="date" @change="recalculate" />
  </el-form-item>
  <el-form-item label="提醒方式">
    <el-select v-model="fields.reminder_mode" @change="modeChanged">
      <el-option label="不提醒" value="none" />
      <el-option label="仅提醒一次" value="once" />
      <el-option label="每天提醒至到期日" value="daily" />
    </el-select>
  </el-form-item>
  <template v-if="fields.reminder_mode !== 'none'">
    <el-form-item label="提前提醒（天）" prop="remind_days_before" :rules="[{ required: true, message: '请输入提前天数' }]">
      <el-input-number v-model="fields.remind_days_before" :min="0" :precision="0" @change="recalculate" />
    </el-form-item>
    <el-form-item label="提醒开始日" prop="next_reminder_start_date" :rules="startRules">
      <el-date-picker v-model="fields.next_reminder_start_date" value-format="YYYY-MM-DD" type="date" placeholder="按提前天数计算" @change="adjustLead" />
    </el-form-item>
    <el-form-item label="到期后继续提醒（天）" prop="remind_days_after" :rules="[{ required: true, message: '请输入天数，0 表示不再提醒' }]">
      <el-input-number v-model="fields.remind_days_after" :min="0" :precision="0" />
    </el-form-item>
  </template>
  <p class="schedule-note subscription-form-wide" aria-live="polite">
    {{ fields.reminder_mode === 'none' ? '不发送到期或逾期提醒' : summary }}
  </p>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'
import type { Subscription } from '@/api/subscription'
import { DEFAULT_REMIND_DAYS_BEFORE, addSubscriptionPeriod, reminderStart, subscriptionExpiry } from '@/utils/subscription-duration'

type Fields = Pick<Subscription, 'current_expiry_date' | 'renewal_period_unit' | 'renewal_period_value' |
  'next_reminder_start_date' | 'reminder_mode' | 'remind_days_before' | 'remind_days_after'>
const props = defineProps<{ form: Fields; previous?: string; start?: string | null }>()
const fields = computed(() => props.form)
const expiryRules = computed(() => [{ required: true, message: '请选择到期日' }, {
  validator: () => !props.previous || fields.value.current_expiry_date > props.previous,
  message: '新到期日必须晚于原到期日'
}])
const startRules = [{
  validator: () => !fields.value.next_reminder_start_date || fields.value.next_reminder_start_date <= fields.value.current_expiry_date,
  message: '提醒开始日不能晚于到期日'
}]
const recalculate = () => {
  const form = fields.value
  form.remind_days_before ??= DEFAULT_REMIND_DAYS_BEFORE
  form.next_reminder_start_date = form.reminder_mode === 'none' ? null : reminderStart(form.current_expiry_date, form.remind_days_before)
}
const modeChanged = () => {
  if (fields.value.reminder_mode === 'none' || !fields.value.next_reminder_start_date) recalculate()
}
const suggestedExpiry = computed(() => subscriptionExpiry(props.start, fields.value.renewal_period_value,
  fields.value.renewal_period_unit, props.previous))
watch(suggestedExpiry, (expiry, previousSuggestion) => {
  const form = fields.value
  if (!props.previous && form.current_expiry_date && form.current_expiry_date !== previousSuggestion) return
  form.current_expiry_date = expiry
  recalculate()
})
const adjustLead = () => {
  const { current_expiry_date: end, next_reminder_start_date: start } = fields.value
  if (!start) return recalculate()
  if (end && start <= end) fields.value.remind_days_before = (Date.parse(end) - Date.parse(start)) / 86400000
}
const summary = computed(() => {
  const { current_expiry_date: end, next_reminder_start_date: start, remind_days_after: after, reminder_mode: mode } = fields.value
  if (!end || !start || start > end) return '设置到期日后自动计算提醒日期'
  const first = mode === 'once' ? `${start} 提醒一次` : `${start} 至 ${end} 每天提醒`
  return after ? `${first}；逾期后每天提醒至 ${addSubscriptionPeriod(end, after, 'day')}` : `${first}；逾期后不提醒`
})
</script>

<style scoped>
.period { display: grid; grid-template-columns: minmax(0, 3fr) minmax(76px, 2fr); gap: 8px; width: 100%; }
:deep(.el-input-number), :deep(.el-date-editor.el-input) { width: 100%; }
.schedule-note { margin: 0 0 18px; padding: 10px 12px; border-radius: 8px; color: var(--color-text-secondary); background: var(--color-bg-hover); font-size: 13px; line-height: 1.6; }
</style>
