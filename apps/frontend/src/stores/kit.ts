import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { getUserKits, type Kit } from '@/api/kit'
import { selectAccessibleKit } from './kit-selection'

export const useKitStore = defineStore('kit', () => {
  const kits = ref<Kit[]>([])
  const currentKit = ref<Kit | null>(null)
  const currentKitId = computed(() => currentKit.value?.id ?? null)
  const isLoading = ref(false)
  const loadFailed = ref(false)
  const unavailableMessage = computed(() => {
    if (isLoading.value) return '正在加载套账'
    return loadFailed.value ? '套账加载失败，请重新加载' : '暂无可访问的启用套账，请联系管理员授权'
  })
  let generation = 0

  function select(kit: Kit | null) {
    currentKit.value = kit
    localStorage.removeItem('currentKit')
    localStorage.removeItem('viewAllKits')
    if (kit) localStorage.setItem('currentKitId', String(kit.id))
    else localStorage.removeItem('currentKitId')
  }

  function switchKit(id: number) {
    const kit = kits.value.find(k => k.id === id && k.status === 'active')
    if (!kit) return false
    select(kit)
    return true
  }

  function initializeKit(list: Kit[], defaultKit?: Kit | null) {
    generation++
    isLoading.value = false
    loadFailed.value = false
    const selection = selectAccessibleKit(list, localStorage.getItem('currentKitId'), defaultKit?.id)
    kits.value = selection.kits
    select(selection.current)
  }

  function clearKits() {
    initializeKit([])
  }

  async function refreshKits(userId: number) {
    const request = ++generation
    isLoading.value = true
    try {
      const list = await getUserKits(userId)
      if (generation === request) initializeKit(list)
    } catch (error) {
      if (generation === request) {
        clearKits()
        loadFailed.value = true
      }
      throw error
    }
  }

  return { kits, currentKit, currentKitId, isLoading, unavailableMessage, switchKit, initializeKit, refreshKits, clearKits }
})

