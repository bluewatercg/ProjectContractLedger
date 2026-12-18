<template>
  <div class="page-container">
    <header class="page-header">
      <div><h2 class="page-title">用户管理</h2><p>管理系统账号、用户角色与启用状态</p></div>
      <el-button type="primary" @click="handleCreate"><el-icon><Plus /></el-icon>新建用户</el-button>
    </header>
    <section class="users">
      <form class="filters" @submit.prevent="handleSearch">
        <el-input v-model="searchForm.username" aria-label="用户名" placeholder="搜索用户名" clearable />
        <el-input v-model.trim="searchForm.email" aria-label="邮箱" placeholder="搜索邮箱" clearable />
        <el-select v-model="searchForm.role" aria-label="角色" placeholder="全部角色" clearable>
          <el-option label="管理员" value="admin" />
          <el-option label="普通用户" value="user" />
        </el-select>
        <el-select v-model="searchForm.status" aria-label="状态" placeholder="全部状态" clearable>
          <el-option label="启用" value="active" />
          <el-option label="禁用" value="inactive" />
        </el-select>
        <el-button type="primary" native-type="submit">查询</el-button>
        <el-button link type="primary" @click="handleReset">重置</el-button>
      </form>
      <el-table :data="tableData" v-loading="loading" row-key="id">
        <el-table-column prop="username" label="用户名" min-width="148">
          <template #default="{ row }">
            <div class="user"><span class="initial">{{ (row.full_name || row.username).slice(0, 1) }}</span>{{ row.username }}</div>
            <small>ID：{{ row.id }}</small>
          </template>
        </el-table-column>
        <el-table-column prop="full_name" label="姓名" min-width="110" />
        <el-table-column prop="email" label="邮箱 / 电话" min-width="200">
          <template #default="{ row }">{{ row.email }}<small>{{ row.phone }}</small></template>
        </el-table-column>
        <el-table-column prop="role" label="角色" width="100" align="center">
          <template #default="{ row }">
            <el-tag :type="row.role === 'admin' ? 'primary' : 'info'">
              {{ row.role === 'admin' ? '管理员' : '普通用户' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="status" label="状态" width="100" align="center">
          <template #default="{ row }">
            <el-tag :type="row.status === 'active' ? 'success' : 'danger'">
              {{ row.status === 'active' ? '启用' : '禁用' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="created_at" label="创建时间" width="180" align="center">
          <template #default="{ row }">
            {{ formatDate(row.created_at) }}
          </template>
        </el-table-column>
        <el-table-column label="操作" width="126" align="center" fixed="right">
          <template #default="{ row }">
            <el-button type="primary" link @click="handleEdit(row)">编辑</el-button>
            <el-button type="danger" link @click="handleDelete(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>

      <!-- 分页 -->
      <div class="pager">
        <el-pagination
          v-model:current-page="pagination.currentPage"
          v-model:page-size="pagination.pageSize"
          :page-sizes="[10, 20, 50, 100]"
          layout="total, sizes, prev, pager, next, jumper"
          :total="pagination.total"
          @size-change="handleSizeChange"
          @current-change="handleCurrentChange"
        />
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { getUserList, deleteUser } from '@/api/user'
import type { User } from '@/api/user'

const router = useRouter()

// 搜索表单
const searchForm = reactive({
  username: '',
  email: '',
  role: '',
  status: ''
})

// 表格数据
const loading = ref(false)
const tableData = ref<User[]>([])
const pagination = reactive({
  currentPage: 1,
  pageSize: 10,
  total: 0
})

// 加载数据
const loadData = async () => {
  loading.value = true
  try {
    const params = {
      page: pagination.currentPage,
      pageSize: pagination.pageSize,
      ...Object.fromEntries(
        Object.entries(searchForm).filter(([, value]) => value !== '' && value != null)
      )
    }
    const res = await getUserList(params)
    if (res && res.list) {
      tableData.value = res.list
      pagination.total = res.total
    } else {
      tableData.value = []
      pagination.total = 0
    }
  } catch (error) {
    console.error('Failed to load user list:', error)
    ElMessage.error('获取用户列表失败')
  } finally {
    loading.value = false
  }
}

// 搜索
const handleSearch = () => {
  pagination.currentPage = 1
  loadData()
}

// 重置
const handleReset = () => {
  searchForm.username = ''
  searchForm.email = ''
  searchForm.role = ''
  searchForm.status = ''
  handleSearch()
}

// 新建
const handleCreate = () => {
  router.push('/user-list/create')
}

// 编辑
const handleEdit = (row: User) => {
  router.push(`/user-list/${row.id}/edit`)
}

// 删除
const handleDelete = async (row: User) => {
  try {
    await ElMessageBox.confirm('确定要删除该用户吗？此操作不可恢复。', '警告', {
      type: 'warning',
      confirmButtonText: '确定',
      cancelButtonText: '取消'
    })
    
    await deleteUser(row.id)
    ElMessage.success('删除成功')
    loadData()
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to delete user:', error)
      ElMessage.error('删除失败')
    }
  }
}

// 分页
const handleSizeChange = (val: number) => {
  pagination.pageSize = val
  loadData()
}

const handleCurrentChange = (val: number) => {
  pagination.currentPage = val
  loadData()
}

// 格式化日期
const formatDate = (dateStr: string) => {
  if (!dateStr) return '-'
  return new Date(dateStr).toLocaleString()
}

onMounted(() => {
  loadData()
})
</script>

<style scoped>
p { margin: 6px 0 0; color: var(--color-text-secondary); font-size: 14px; line-height: 1.6; }
.users { min-width: 0; background: white; border: 1px solid var(--color-border-base); border-radius: 14px; padding: 18px 23px; }
.filters, .user { display: flex; align-items: center; gap: 12px; }
.filters { flex-wrap: wrap; margin-bottom: 18px; }
.filters .el-input { width: min(100%, 190px); }
.filters .el-select { width: 149px; }
.filters .el-button { margin: 0; }
.el-table { --el-table-header-bg-color: #f5f7fc; --el-table-header-text-color: #4e6485; --el-table-text-color: var(--color-text-primary); border: 1px solid var(--color-border-base); border-radius: 10px; }
:deep(.el-table td) { padding: 12px 0; }
:deep(.el-table .cell) { overflow-wrap: anywhere; }
.initial { display: grid; place-items: center; flex: none; width: 32px; height: 32px; border-radius: 50%; color: var(--color-primary); background: #f1efff; }
small { display: block; color: var(--color-text-secondary); }
.user + small { padding-left: 44px; }
.pager { overflow-x: auto; margin-top: 18px; }
.el-pagination { width: max-content; margin-left: auto; }
@media (max-width: 600px) {
  .users { padding: 12px; }
  .filters .el-select, .filters .el-input { flex: 1 1 125px; }
}
</style>
