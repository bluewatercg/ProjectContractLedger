<template>
  <el-button
    v-if="(contract.status === 'active' || contract.status === 'completed') &&
      !contract.successorCount && (!latestId || latestId === contract.id)"
    type="primary"
    title="带入这份合同的资料，新建续签合同"
    @click.stop="$router.push({
      name: 'ContractCreate',
      query: { customerId: contract.customer_id, previousContractId: contract.id },
    })"
  >续签此合同</el-button>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { Contract } from '@/api/types'

const props = defineProps<{
  contract: Pick<Contract, 'id' | 'customer_id' | 'status' | 'successorCount' | 'contractTimeline'>
}>()
const latestId = computed(() => props.contract.contractTimeline?.latestContractId)
</script>
