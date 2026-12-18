<template>
  <div class="page-container">
    <header class="page-header">
      <h2 class="page-title">{{ isEdit ? '编辑用户' : '新建用户' }}</h2>
      <el-button @click="router.push('/user-list')">返回用户列表</el-button>
    </header>
    <div class="account-layout" v-loading="loading">
      <el-form ref="formRef" :model="form" :rules="rules" label-position="top">
        <section>
          <h3>账户信息</h3>
          <el-form-item label="用户名" prop="username">
            <el-input v-model="form.username" :disabled="isEdit" placeholder="请输入用户名" />
          </el-form-item>
          <el-form-item label="姓名" prop="full_name">
            <el-input v-model="form.full_name" placeholder="请输入真实姓名" />
          </el-form-item>
          <el-form-item label="邮箱" prop="email">
            <el-input v-model.trim="form.email" type="email" maxlength="100" placeholder="请输入唯一邮箱地址" />
          </el-form-item>
          <el-form-item label="联系电话" prop="phone">
            <el-input v-model.trim="form.phone" type="tel" maxlength="20" placeholder="可填写手机号或座机" />
          </el-form-item>
          <el-form-item label="密码" prop="password" :required="!isEdit">
            <el-input
              v-model="form.password"
              type="password"
               :placeholder="isEdit ? '留空表示不修改' : '请输入密码'"
              show-password
            />
          </el-form-item>
        </section>
        <section>
          <h3>角色与状态</h3>
          <div class="permissions">
            <el-form-item label="角色" prop="role">
              <el-radio-group v-model="form.role" class="roles">
                <el-radio value="admin">管理员</el-radio>
                <el-radio value="user">普通用户</el-radio>
              </el-radio-group>
            </el-form-item>
            <el-form-item label="账户状态" prop="status">
              <el-radio-group v-model="form.status">
                <el-radio value="active">启用</el-radio>
                <el-radio value="inactive">禁用</el-radio>
              </el-radio-group>
            </el-form-item>
          </div>
        </section>
        <footer>
          <el-button @click="handleBack">取消</el-button>
          <el-button type="primary" :loading="loading" @click="handleSubmit">{{ isEdit ? '保存修改' : '创建用户' }}</el-button>
        </footer>
      </el-form>
      <aside>
        <h3>账号预览</h3>
        <div class="preview">
          <span class="initial">{{ (form.full_name || form.username || '—').slice(0, 1) }}</span>
          <strong>{{ form.full_name || '—' }}</strong>
          <span>{{ form.username }}</span>
          <div>
            <el-tag>{{ form.role === 'admin' ? '管理员' : '普通用户' }}</el-tag>
            <el-tag :type="form.status === 'active' ? 'success' : 'info'">{{ form.status === 'active' ? '启用' : '禁用' }}</el-tag>
          </div>
        </div>
        <p>套账访问和对账审批权限，在「套账管理」中单独授权。</p>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import { getUserDetail, createUser, updateUser } from '@/api/user'

const route = useRoute()
const router = useRouter()
const formRef = ref<FormInstance>()
const loading = ref(false)

const isEdit = computed(() => {
  return !!route.params.id
})

const form = reactive({
  username: '',
  email: '',
  password: '',
  full_name: '',
  phone: '',
  role: 'user',
  status: 'active'
})

const rules = reactive<FormRules>({
  username: [
    { required: true, message: '请输入用户名', trigger: 'blur' },
    { min: 3, max: 50, message: '长度在 3 到 50 个字符', trigger: 'blur' }
  ],
  email: [
    { required: true, message: '请输入邮箱', trigger: 'blur' },
    { type: 'email', message: '邮箱格式不正确', trigger: 'blur' }
  ],
  password: [
    { required: !isEdit.value, min: 6, max: 50, message: '密码长度为 6 到 50 个字符', trigger: 'blur' }
  ],
  full_name: [
    { required: true, message: '请输入姓名', trigger: 'blur' },
    { min: 2, max: 50, message: '长度在 2 到 50 个字符', trigger: 'blur' }
  ],
  role: [
    { required: true, message: '请选择角色', trigger: 'change' }
  ],
  status: [
    { required: true, message: '请选择状态', trigger: 'change' }
  ]
})

// 加载数据
const loadData = async (id: number) => {
  loading.value = true
  try {
    const res = await getUserDetail(id)
    if (res) {
      form.username = res.username
      form.email = res.email
      form.full_name = res.full_name || ''
      form.phone = res.phone || ''
      form.role = res.role
      form.status = res.status
    }
  } catch (error) {
    console.error('Failed to load user detail:', error)
    ElMessage.error('获取用户详情失败')
  } finally {
    loading.value = false
  }
}

// 提交表单
const handleSubmit = async () => {
  if (!formRef.value) return
  
  await formRef.value.validate(async (valid) => {
    if (valid) {
      loading.value = true
      try {
        if (isEdit.value) {
          const id = Number(route.params.id)
          const params: any = { ...form }
          if (!params.password) {
            delete params.password
          }
          delete params.username // 不更新用户名
          await updateUser(id, params)
          ElMessage.success('更新成功')
        } else {
          await createUser(form)
          ElMessage.success('创建成功')
        }
        router.push('/user-list')
      } catch (error: any) {
        console.error('Failed to submit form:', error)
        ElMessage.error(error.message || '操作失败')
      } finally {
        loading.value = false
      }
    }
  })
}

const handleBack = () => {
  router.back()
}

onMounted(() => {
  if (isEdit.value) {
    loadData(Number(route.params.id))
  }
})
</script>

<style scoped>
.initial { display: inline-grid; place-items: center; flex: none; width: 64px; height: 64px; border-radius: 50%; color: white; background: var(--color-primary); font-size: 24px; }
.account-layout { display: grid; align-items: start; grid-template-columns: 2.2fr 1fr; gap: 18px; }
.el-form, aside { min-width: 0; background: white; border: 1px solid var(--color-border-base); border-radius: 14px; }
section, aside, footer { padding: 22px 24px; }
section { padding-bottom: 6px; border-bottom: 1px solid var(--color-border-base); }
h3 { margin: 0 0 20px; font-size: 18px; }
.permissions, .roles, footer { display: flex; flex-wrap: wrap; gap: 12px; }
.permissions { column-gap: 36px; }
.roles .el-radio { height: 54px; margin: 0; padding: 0 14px; border-radius: 8px; background: #f5f7fb; }
.roles .is-checked { background: #f1efff; }
footer { justify-content: flex-end; }
footer .el-button { margin: 0; }
.preview { display: grid; justify-items: center; gap: 10px; overflow-wrap: anywhere; color: var(--color-text-secondary); padding: 14px 0 24px; }
strong { font-size: 18px; color: var(--color-text-primary); }
.el-tag + .el-tag { margin-left: 8px; }
p { line-height: 1.7; color: #4936be; background: #f5f4ff; padding: 14px; border-radius: 8px; margin: 0; }
@media (max-width: 920px) { .account-layout { grid-template-columns: minmax(0, 1fr); } }
</style>
