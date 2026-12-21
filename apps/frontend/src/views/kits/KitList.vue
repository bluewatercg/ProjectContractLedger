<template>
  <section class="kit-page" v-loading="loading">
    <header class="page-header">
      <div><h2 class="page-title">套账管理</h2><p>分别管理套账的访问权限和对账审批。</p></div>
      <el-button type="primary" @click="open('create')"><el-icon><Plus /></el-icon>新建套账</el-button>
    </header>
    <div class="panel">
      <form class="filters" @submit.prevent="search">
        <el-input v-model.trim="keyword" clearable placeholder="搜索套账名称或编码" aria-label="搜索套账" @clear="search">
          <template #prefix><el-icon><Search /></el-icon></template>
        </el-input>
        <el-select v-model="status" aria-label="套账状态" placeholder="全部状态" clearable @change="search">
          <el-option label="启用" value="active" /><el-option label="停用" value="inactive" />
        </el-select>
        <el-select v-model="approval" aria-label="审批模式" placeholder="全部审批模式" clearable @change="search">
          <el-option label="开启" value="on" /><el-option label="免审批" value="off" />
        </el-select>
        <el-button type="primary" native-type="submit">查询</el-button>
        <el-button link type="primary" @click="reset">重置</el-button>
      </form>
      <el-table :data="filtered.slice((page - 1) * 10, page * 10)" row-key="id" empty-text="暂无匹配的套账">
        <el-table-column label="套账 / 编码" min-width="180">
          <template #default="{ row }"><strong>{{ row.name }}</strong>
            <el-tag v-if="row.id === store.currentKitId" size="small">当前</el-tag>
            <small>{{ row.code }}</small>
          </template>
        </el-table-column>
        <el-table-column label="授权人数" width="100"><template #default="{ row }">{{ row.userIds.length }} 人</template></el-table-column>
        <el-table-column label="对账审批" width="110"><template #default="{ row }">
          <el-tag :type="row.reconciliation_requires_approval ? 'primary' : 'info'">{{ row.reconciliation_requires_approval ? '开启' : '免审批' }}</el-tag>
        </template></el-table-column>
        <el-table-column label="指定审批人" min-width="150"><template #default="{ row }">{{ names(row.approverIds) }}</template></el-table-column>
        <el-table-column label="套账状态" width="100"><template #default="{ row }">
          <el-tag :type="row.status === 'active' ? 'success' : 'info'">{{ row.status === 'active' ? '启用' : '停用' }}</el-tag>
        </template></el-table-column>
        <el-table-column label="操作" width="194" fixed="right"><template #default="{ row }">
          <el-button link type="primary" @click="open('edit', row)">编辑</el-button>
          <el-button link type="primary" @click="open('grant', row)">用户授权</el-button>
          <el-button link type="primary" @click="toggle(row)">{{ row.status === 'active' ? '停用' : '重新启用' }}</el-button>
        </template></el-table-column>
      </el-table>
      <footer>共 {{ filtered.length }} 条记录<el-pagination v-model:current-page="page" :total="filtered.length" layout="prev, pager, next" background small /></footer>
    </div>
    <p class="notice"><el-icon><InfoFilled /></el-icon> 未开启审批的套账，确认核对后直接生效。切换设置不改变已有记录的审批状态。</p>

    <el-dialog v-model="visible" :title="mode === 'grant' ? `用户授权 · ${draft.name}` : mode === 'edit' ? '编辑套账' : '新建套账'"
      :width="mode === 'grant' ? 'min(720px, calc(100vw - 24px))' : 'min(628px, calc(100vw - 24px))'" align-center :close-on-click-modal="false" destroy-on-close>
      <el-form v-if="mode !== 'grant'" label-position="top" :model="draft">
        <div class="pair">
          <el-form-item label="套账名称" required><el-input v-model.trim="draft.name" maxlength="100" /></el-form-item>
          <el-form-item label="套账编码" required><el-input v-model.trim="draft.code" maxlength="50" :disabled="mode === 'edit'" /></el-form-item>
        </div>
        <el-form-item label="描述"><el-input v-model.trim="draft.description" type="textarea" maxlength="500" /></el-form-item>
        <el-form-item label="套账状态">
          <el-radio-group v-model="draft.status"><el-radio value="active">启用</el-radio><el-radio value="inactive">停用</el-radio></el-radio-group>
        </el-form-item>
      </el-form>
      <div class="approval">
        <div class="line"><strong>对账需要审批</strong><el-switch v-model="draft.reconciliation_requires_approval" aria-label="对账需要审批" :active-text="draft.reconciliation_requires_approval ? '已开启' : '关闭'" /></div>
        <p>{{ draft.reconciliation_requires_approval ? '指定审批人中的任意一人可以审批，也可以审批自己提交的记录。' : '确认对账即生效，保留操作人和时间。已有待审批记录仍需审批。' }}</p>
      </div>
      <template v-if="mode === 'grant' || mode === 'create' || draft.reconciliation_requires_approval">
        <div class="line members"><el-input v-model.trim="query" placeholder="搜索姓名或用户名" aria-label="搜索用户" clearable />
          <span>已授权 {{ draft.userIds.length }} 人 · 审批人 {{ draft.approverIds.length }} 人</span>
        </div>
        <el-table :data="options" row-key="id" max-height="300" empty-text="无匹配用户">
          <el-table-column label="用户" min-width="160"><template #default="{ row }">
            {{ row.full_name || row.username }}{{ row.id === auth.user?.id ? '（本人）' : '' }}
            <small>{{ row.username }} {{ row.status === 'inactive' ? '已停用' : '' }}</small>
          </template></el-table-column>
          <el-table-column label="系统角色" width="100"><template #default="{ row }">{{ row.role === 'admin' ? '管理员' : '普通用户' }}</template></el-table-column>
          <el-table-column label="访问套账" align="center" width="100"><template #default="{ row }">
            <el-checkbox :model-value="draft.userIds.includes(row.id)" :aria-label="`${row.username} 访问套账`"
              :disabled="row.status !== 'active' && !draft.userIds.includes(row.id)" @change="access(row.id, !!$event)" />
          </template></el-table-column>
          <el-table-column label="对账审批人" align="center" width="115"><template #default="{ row }">
            <el-checkbox v-if="draft.userIds.includes(row.id) && row.status === 'active'" :model-value="draft.approverIds.includes(row.id)"
              :aria-label="`${row.username} 对账审批人`" @change="setFlag(draft.approverIds, row.id, !!$event)" />
            <span v-else>—</span>
          </template></el-table-column>
        </el-table>
        <p class="notice">仅限本套账。审批人必须有套账访问权限；管理员身份不自动授予审批权。</p>
      </template>
      <template #footer>
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="save">{{ mode === 'grant' ? '保存授权' : mode === 'create' ? '创建套账' : '保存' }}</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { getAllKits, createKit, updateKit, type ManagedKit } from '@/api/kit'
import { getUserList, type User, type UserListResult } from '@/api/user'
import { useAuthStore } from '@/stores/auth'
import { useKitStore } from '@/stores/kit'

const store = useKitStore()
const auth = useAuthStore()
const kits = ref<ManagedKit[]>([])
const users = ref<User[]>([])
const loading = ref(false)
const keyword = ref('')
const status = ref('')
const approval = ref('')
const page = ref(1)
const searchKey = ref('')
const filtered = computed(() => kits.value.filter(k =>
  (!status.value || k.status === status.value) &&
  (!approval.value || k.reconciliation_requires_approval === (approval.value === 'on')) &&
  `${k.name} ${k.code}`.toLowerCase().includes(searchKey.value)))
function search() {
  searchKey.value = keyword.value.toLowerCase()
  page.value = 1
}
function reset() {
  keyword.value = status.value = approval.value = ''
  search()
}
const display = computed(() => new Map(users.value.map(u => [u.id, u.full_name?.trim() || u.username?.trim()])))
function names(ids: number[]) {
  return ids.map(id => display.value.get(id) || '未知审批人').join('、') || '—'
}
async function load() {
  loading.value = true
  try {
    const members: User[] = []
    for (let page = 1; ; page++) {
      const result: UserListResult = await getUserList({ page, pageSize: 100 })
      members.push(...result.list)
      if (members.length >= result.total || !result.list.length) break
    }
    users.value = members
    kits.value = await getAllKits()
  } finally {
    loading.value = false
  }
}
onMounted(load)

const mode = ref<'grant' | 'edit' | 'create'>('create')
const visible = ref(false)
const saving = ref(false)
const query = ref('')
const options = computed(() => users.value.filter(u => `${u.full_name || ''} ${u.username}`.toLowerCase().includes(query.value.toLowerCase())))
function blank(): ManagedKit {
  return { id: 0, name: '', code: '', description: '', status: 'active', reconciliation_requires_approval: false,
    userIds: auth.user ? [auth.user.id] : [], approverIds: [] }
}
const draft = ref(blank())
function open(action: typeof mode.value, row?: ManagedKit) {
  mode.value = action
  query.value = ''
  draft.value = row ? { ...row, userIds: [...row.userIds], approverIds: [...row.approverIds] } : blank()
  visible.value = true
}
function setFlag(list: number[], id: number, checked: boolean) {
  const index = list.indexOf(id)
  if (checked && index < 0) list.push(id)
  if (!checked && index >= 0) list.splice(index, 1)
}
function access(id: number, checked: boolean) {
  setFlag(draft.value.userIds, id, checked)
  if (!checked) setFlag(draft.value.approverIds, id, false)
}
async function refresh() {
  await Promise.all([load(), auth.user && store.refreshKits(auth.user.id)])
}
async function toggle(row: ManagedKit) {
  const active = row.status === 'active'
  const action = active ? '停用' : '重新启用'
  try {
    await ElMessageBox.confirm(`确定${action}套账「${row.name}」吗？历史记录和用户授权将保留。`, action)
  } catch { return }
  await updateKit(row.id, { status: active ? 'inactive' : 'active' })
  await refresh()
}
async function save() {
  if (saving.value) return
  const { id, name, code, description, status, userIds, approverIds, reconciliation_requires_approval } = draft.value
  if (!name || !code) return ElMessage.warning('请填写套账名称和编码')
  if (reconciliation_requires_approval && !approverIds.length) return ElMessage.warning('请至少指定一位有访问权限的审批人')
  saving.value = true
  try {
    const grants = { userIds, approverIds, reconciliation_requires_approval }
    if (!id) await createKit({ name, code, description, status, ...grants })
    else if (mode.value === 'grant') await updateKit(id, grants)
    else {
      const original = kits.value.find(k => k.id === id)!
      const changed = [userIds, approverIds].some((list, i) => {
        const previous = i ? original.approverIds : original.userIds
        return previous.length !== list.length || previous.some(uid => !list.includes(uid))
      })
      await updateKit(id, { name, description, status, reconciliation_requires_approval, ...(changed ? grants : {}) })
    }
    visible.value = false
    ElMessage.success('已保存')
    await refresh()
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.kit-page { --el-color-primary: #543bf5; color: #162b49; }
header, footer, .line, .filters { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
p, small, footer, .members { color: #5f7392; font-size: 13px; }
p { margin: 6px 0 0; line-height: 1.7; }
.panel { min-width: 0; background: white; border: 1px solid var(--color-border-base); border-radius: 14px; padding: 18px 23px; }
.filters { justify-content: flex-start; margin-bottom: 18px; }
.filters .el-input, .members .el-input { width: min(275px, 100%); }
.filters .el-select { width: 149px; }
.el-button + .el-button { margin-left: 6px; }
small { display: block; margin-top: 3px; }
strong + .el-tag { margin-left: 10px; }
.el-table { --el-table-header-bg-color: #f5f7fc; --el-table-header-text-color: #4e6485; --el-table-text-color: #152948; border: 1px solid #e1e8f3; border-radius: 8px; }
.panel :deep(.el-table-fixed-column--right .cell) { display: flex; flex-wrap: wrap; gap: 6px; }
.panel :deep(.el-table td) { padding: 15px 0; }
footer { margin-top: 18px; }
.el-pagination { max-width: 100%; overflow-x: auto; }
:deep(.el-dialog__title), :deep(.el-table .cell) { overflow-wrap: anywhere; }
:deep(.el-dialog__header), :deep(.el-dialog__footer) { padding: 12px; }
:deep(.el-dialog__header) { padding-right: 36px; border-bottom: 1px solid var(--color-border-base); }
:deep(.el-dialog__footer) { border-top: 1px solid var(--color-border-base); }

.approval, .notice { color: #4936be; padding: 13px 16px; background: #f5f4ff; border-radius: 8px; }
.approval { color: inherit; border: 1px solid #e5e2ff; }
.notice, .members { margin: 16px 0; }
.pair { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(200px,100%),1fr)); gap: 0 18px; }
:deep(.el-dialog__body) { max-height: 68vh; overflow-y: auto; padding: 18px 10px; }
@media (max-width: 600px) { .panel { padding: 12px; } .filters .el-select { flex: 1 1 125px; } }
</style>
