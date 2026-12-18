<template>
  <el-tag :type="tones[status]" effect="light">
    {{ status === 'rejected' ? '已退回' : status === 'exempt' ? '已核对' : checks[status] }}
  </el-tag>
</template>

<script setup lang="ts">
import type { PaymentCheckStatus } from '@/api/types'
import { checks } from '../payments/receipt'

defineProps<{ status: PaymentCheckStatus }>()
const tones = { unchecked: 'warning', pending: 'primary', approved: 'success', exempt: 'success', rejected: 'danger' } as const
</script>

<style scoped>
.el-tag { border: none; border-radius: 6px; font-size: 13px; }
.el-tag::before { content: ''; width: 6px; height: 6px; background: currentColor; border-radius: 50%; margin-right: 6px; }
</style>
