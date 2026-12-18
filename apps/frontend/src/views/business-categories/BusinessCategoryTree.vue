<template>
  <div class="page-container">
    <div class="page-header">
      <div><h2 class="page-title">业务类型管理</h2><p>维护分类层级和合同归属</p></div>
      <el-button type="primary" @click="handleAddRoot">
        <el-icon><Plus /></el-icon>新建分类
      </el-button>
    </div>

    <div class="catalog" v-loading="loading">
      <section>
        <h3>分类目录</h3>
        <el-input placeholder="搜索分类名称" clearable @input="treeRef?.filter($event)" />
      <el-empty v-if="!loading && treeData.length === 0" description="暂无业务类型，请添加根分类" />
      <el-tree
        v-else
        ref="treeRef"
        highlight-current
        :current-node-key="treeData[0]?.id"
        :filter-node-method="(term: string, item: BusinessCategory) => item.name.includes(term)"
        :data="treeData"
        node-key="id"
        :props="treeProps"
        draggable
        default-expand-all
        :allow-drag="allowDrag"
        :allow-drop="allowDrop"
        @node-drop="handleDrop"
      >
        <template #default="{ data }">
          <div class="tree-node">
            <span class="tree-node-label">
              <span class="tree-node-name" :title="data.name">{{ data.name }}</span>
              <el-tag v-if="data.status === 'disabled'" size="small" type="info" class="status-tag">
                已禁用
              </el-tag>
            </span>

          </div>
        </template>
      </el-tree>
      </section>
      <section>
        <template v-for="data in [treeRef?.getCurrentNode() || treeData[0]]" :key="data?.id">
          <template v-if="data">
            <p>{{ treeRef?.getNode(data.id)?.parent?.data?.name || '根分类' }}</p>
            <h3>{{ data.name }} <el-tag :type="data.status === 'active' ? 'success' : 'info'">{{ data.status === 'active' ? '启用' : '禁用' }}</el-tag></h3>
            <span class="tree-node-actions">
              <el-button  type="primary" @click.stop="handleAddChild(data)">
                添加子分类
              </el-button>
              <el-button  type="primary" @click.stop="handleEdit(data)">
                编辑
              </el-button>
              <el-button

                text
                :type="data.status === 'active' ? 'warning' : 'success'"
                @click.stop="handleToggleStatus(data)"
              >
                {{ data.status === 'active' ? '禁用' : '启用' }}
              </el-button>
              <el-button  type="danger" @click.stop="handleDelete(data)">
                删除
              </el-button>
            </span>
            <div class="children">
              <h3>子分类 · {{ data.children?.length || 0 }}</h3>
              <button v-for="child in data.children" :key="child.id" @click="treeRef.setCurrentKey(child.id)">{{ child.name }}</button>
              <el-button text type="primary" @click="$router.push('/contracts')">合同管理</el-button>
            </div>
          </template>
        </template>
      </section>
    </div>

    <!-- Create/Edit Dialog -->
    <el-dialog v-model="dialogVisible" :title="dialogTitle" width="min(400px, 94vw)" @close="resetForm">
      <el-form ref="formRef" :model="form" :rules="rules" label-width="80px">
        <el-form-item label="名称" prop="name">
          <el-input v-model="form.name" placeholder="请输入分类名称" maxlength="50" show-word-limit />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" @click="handleSubmit" :loading="submitting">确定</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus } from '@element-plus/icons-vue'
import { businessCategoryApi } from '@/api/business-category'
import type { BusinessCategory } from '@/api/types'
import type { FormInstance, FormRules } from 'element-plus'
import type Node from 'element-plus/es/components/tree/src/model/node'

// State
const treeRef = ref()
const formRef = ref<FormInstance>()
const treeData = ref<BusinessCategory[]>([])
const loading = ref(false)
const dialogVisible = ref(false)
const editingId = ref<number | null>(null)
const parentId = ref<number | null>(null)
const form = ref({ name: '' })
const submitting = ref(false)

// Tree props
const treeProps = {
  label: 'name',
  children: 'children'
}

// Form rules
const rules: FormRules = {
  name: [
    { required: true, message: '请输入分类名称', trigger: 'blur' },
    { min: 1, max: 50, message: '名称长度在 1 到 50 个字符', trigger: 'blur' }
  ]
}

// Computed
const dialogTitle = computed(() => {
  if (editingId.value) {
    return '编辑业务类型'
  }
  return parentId.value ? '添加子分类' : '添加根分类'
})

// Methods
const fetchTree = async () => {
  loading.value = true
  try {
    const res = await businessCategoryApi.getTree()
    if (res.success) {
      treeData.value = res.data || []
    }
  } catch (error) {
    ElMessage.error('获取业务类型列表失败')
  } finally {
    loading.value = false
  }
}

const handleAddRoot = () => {
  editingId.value = null
  parentId.value = null
  form.value = { name: '' }
  dialogVisible.value = true
}

const handleAddChild = (data: BusinessCategory) => {
  editingId.value = null
  parentId.value = data.id
  form.value = { name: '' }
  dialogVisible.value = true
}

const handleEdit = (data: BusinessCategory) => {
  editingId.value = data.id
  parentId.value = data.parent_id
  form.value = { name: data.name }
  dialogVisible.value = true
}

const handleDelete = async (data: BusinessCategory) => {
  try {
    await ElMessageBox.confirm(
      `确定要删除业务类型"${data.name}"吗？${data.children && data.children.length > 0 ? '该分类下的子分类也将被删除。' : ''}`,
      '删除确认',
      {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning'
      }
    )

    const res = await businessCategoryApi.delete(data.id)
    if (res.success) {
      ElMessage.success('删除成功')
      await fetchTree()
    } else {
      // Check if deletion was blocked due to contracts
      if (res.data?.contractCount && res.data.contractCount > 0) {
        ElMessage.warning(`无法删除：该分类下有 ${res.data.contractCount} 个合同`)
      } else {
        ElMessage.error(res.message || '删除失败')
      }
    }
  } catch (error: any) {
    if (error !== 'cancel') {
      ElMessage.error('删除失败')
    }
  }
}

const handleToggleStatus = async (data: BusinessCategory) => {
  try {
    const action = data.status === 'active' ? '禁用' : '启用'
    await ElMessageBox.confirm(
      `确定要${action}业务类型"${data.name}"吗？`,
      '状态变更',
      {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning'
      }
    )

    const res = await businessCategoryApi.toggleStatus(data.id)
    if (res.success) {
      ElMessage.success(`${action}成功`)
      await fetchTree()
    } else {
      ElMessage.error(res.message || `${action}失败`)
    }
  } catch (error: any) {
    if (error !== 'cancel') {
      ElMessage.error('操作失败')
    }
  }
}

const handleSubmit = async () => {
  if (!formRef.value) return

  await formRef.value.validate(async (valid) => {
    if (!valid) return

    submitting.value = true
    try {
      if (editingId.value) {
        // Update
        const res = await businessCategoryApi.update(editingId.value, { name: form.value.name })
        if (res.success) {
          ElMessage.success('更新成功')
          dialogVisible.value = false
          await fetchTree()
        } else {
          ElMessage.error(res.message || '更新失败')
        }
      } else {
        // Create
        const res = await businessCategoryApi.create({
          name: form.value.name,
          parent_id: parentId.value
        })
        if (res.success) {
          ElMessage.success('创建成功')
          dialogVisible.value = false
          await fetchTree()
        } else {
          ElMessage.error(res.message || '创建失败')
        }
      }
    } catch (error) {
      ElMessage.error(editingId.value ? '更新失败' : '创建失败')
    } finally {
      submitting.value = false
    }
  })
}

const handleDrop = async (draggingNode: Node, dropNode: Node, dropType: 'prev' | 'inner' | 'next') => {
  try {
    const res = await businessCategoryApi.moveNode({
      nodeId: draggingNode.data.id,
      targetId: dropNode.data.id,
      dropType
    })
    if (res.success) {
      ElMessage.success('移动成功')
    } else {
      ElMessage.error(res.message || '移动失败')
      await fetchTree() // Refresh to restore original state
    }
  } catch (error) {
    ElMessage.error('移动失败')
    await fetchTree() // Refresh to restore original state
  }
}

const allowDrag = (node: Node) => {
  // Only allow dragging active nodes
  return node.data.status === 'active'
}

const allowDrop = (_draggingNode: Node, dropNode: Node) => {
  // Only allow dropping on active nodes
  return dropNode.data.status === 'active'
}

const resetForm = () => {
  form.value = { name: '' }
  editingId.value = null
  parentId.value = null
  formRef.value?.resetFields()
}

// Lifecycle
onMounted(() => {
  fetchTree()
})
</script>

<style scoped>
.catalog { display:grid; grid-template-columns: minmax(255px,30%) minmax(0,1fr); gap:20px; }
.catalog > section { background: var(--color-bg-container); border: 1px solid var(--color-border-base); border-radius: 14px; padding:20px; min-width:0; overflow-wrap:anywhere; }
h3 { margin:0 0 16px; font-size:18px; }
p { color:var(--color-text-secondary); margin:6px 0; font-size:14px; }
.el-tree { overflow:auto; margin-top:16px; }
.el-tree :deep(.el-tree-node__content) { height:auto; min-height:42px; border-radius:8px; white-space:normal; }
.el-tree :deep(.is-current > .el-tree-node__content) { color:var(--color-primary); background:var(--el-color-primary-light-9); }
.tree-node { min-width:95px; padding:8px 0; }
.tree-node-actions { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:20px; }
.tree-node-actions .el-button { margin:0; }
.children { padding-top:18px; border-top:1px solid var(--color-border-base); }
.children button { width:100%; text-align:left; padding:14px; background:none; border:0; border-bottom:1px solid var(--color-border-base); cursor:pointer; color:var(--color-primary); overflow-wrap:anywhere; }
@media(max-width:760px) { .catalog { grid-template-columns:minmax(0,1fr); } }
</style>
