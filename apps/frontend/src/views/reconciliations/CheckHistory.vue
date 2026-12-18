<template>
  <section v-loading="loading" class="check-history">
    <h3>核对与审批记录</h3>
    <el-alert v-if="failed" type="error" :closable="false" title="核对记录加载失败，请刷新重试" />
    <p v-else-if="!loading && !history.length">暂无核对记录</p>
    <el-timeline v-else>
      <template v-for="item in history" :key="item.id">
        <el-timeline-item v-if="item.revoked_at" type="warning" :timestamp="dateText(item.revoked_at, true)">
          <b>{{ actor(item.revoker, item.revoked_by) }} 更正收款，撤销本次核对</b>
          <p>{{ item.revoke_reason }}</p>
        </el-timeline-item>
        <el-timeline-item v-if="item.reviewed_at" :type="item.status === 'approved' ? 'success' : 'danger'"
          :timestamp="dateText(item.reviewed_at, true)">
          <b>{{ actor(item.reviewer, item.reviewed_by) }} {{ item.status === 'approved' ? '审批通过' : '退回核对' }}</b>
          <span v-if="item.reviewed_by && item.reviewed_by === item.submitted_by">（本人审批）</span>
          <p v-if="item.review_notes">{{ item.review_notes }}</p>
        </el-timeline-item>
        <el-timeline-item type="primary" :timestamp="dateText(item.submitted_at, true)">
          <b>{{ actor(item.submitter, item.submitted_by) }} 提交核对</b>
          <span v-if="item.status === 'exempt'"> · 免审批，直接生效</span>
          <span v-if="item.status === 'pending' && !item.revoked_at"> · 待审批</span>
          <p>{{ dateText(item.payment_date) }} · {{ money(item.amount) }} · 流水号 {{ item.reference_number || '—' }}</p>
          <p v-if="item.notes">{{ item.notes }}</p>
          <router-link v-if="item.legacy_reconciliation_id" :to="`/reconciliations/${item.legacy_reconciliation_id}`">查看原对账单</router-link>
        </el-timeline-item>
      </template>
    </el-timeline>
  </section>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { reconciliationApi, type CheckHistoryItem } from '@/api/reconciliation'
import { useKitStore } from '@/stores/kit'
import { money } from '../payments/receipt'
import { dateText } from './checks'

const props = defineProps<{ paymentId: number; revision?: number }>()
const kit = useKitStore()
const history = ref<CheckHistoryItem[]>([])
const loading = ref(false)
const failed = ref(false)
const actor = (name: string | null, id: number | null) => name || (id ? `用户 #${id}` : '原经办人')
watch([() => props.paymentId, () => props.revision, () => kit.currentKitId], async ([id, , kitId], _, onCleanup) => {
  let stale = false
  onCleanup(() => { stale = true })
  history.value = []
  failed.value = false
  loading.value = false
  if (!id || !kitId) return
  loading.value = true
  try {
    const { data } = await reconciliationApi.getHistory(id)
    if (!stale) history.value = data || []
  } catch {
    if (!stale) failed.value = true
  } finally {
    if (!stale) loading.value = false
  }
}, { immediate: true })
</script>

<style scoped>
.check-history { min-width: 0; overflow-wrap: anywhere; padding: 18px 20px; background: white; border: 1px solid var(--color-border-base); border-radius: 14px; }
h3 { font-size: 16px; margin: 0 0 20px; }
p { font-size: 13px; color: var(--color-text-secondary); margin: 6px 0; white-space: pre-line; }
.el-timeline { padding-left: 4px; }
.el-timeline-item:last-child { padding-bottom: 0; }
</style>
