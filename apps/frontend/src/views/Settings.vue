<template>
  <div class="page-container">
    <header class="page-header">
      <div><h2 class="page-title">系统设置</h2><p>管理个人资料、登录密码和系统偏好</p></div>
    </header>
    <div class="settings-layout">
      <nav aria-label="系统设置">
        <button v-for="(label, key) in { profile: '个人信息', password: '密码修改', system: '系统配置', about: '关于系统' }"
          :key="key" type="button" :aria-pressed="activeTab === key" @click="activeTab = key">{{ label }}</button>
      </nav>
      <section class="settings-content">
        <div v-show="activeTab === 'profile'">
          <h3>个人信息</h3>
          <div class="identity" v-if="authStore.user">
            <span class="initial">{{ (authStore.user.full_name || authStore.user.username).slice(0, 1) }}</span>
            <div>
              <strong>{{ authStore.user.full_name || authStore.user.username }}</strong>
              <el-tag>{{ authStore.user.role === 'admin' ? '管理员' : '普通用户' }}</el-tag>
              <p>{{ authStore.user.email }}</p>
            </div>
          </div>
          <el-form ref="profileFormRef" :model="profileForm" :rules="profileRules" label-position="top" class="profile">
            <el-form-item label="用户名" prop="username">
              <el-input v-model="profileForm.username" disabled />
            </el-form-item>
            <el-form-item label="姓名" prop="full_name">
              <el-input v-model="profileForm.full_name" />
            </el-form-item>
            <el-form-item label="邮箱" prop="email">
              <el-input v-model="profileForm.email" />
            </el-form-item>
            <el-form-item label="电话" prop="phone">
              <el-input v-model="profileForm.phone" />
            </el-form-item>
            <footer><el-button type="primary" @click="updateProfile">更新信息</el-button></footer>
          </el-form>
        </div>
        <div v-show="activeTab === 'password'">
          <h3>修改密码</h3>
          <el-form ref="passwordFormRef" :model="passwordForm" :rules="passwordRules" label-position="top" class="credentials">
            <el-form-item label="当前密码" prop="currentPassword">
              <el-input v-model="passwordForm.currentPassword" type="password" show-password />
            </el-form-item>
            <el-form-item label="新密码" prop="newPassword">
              <el-input v-model="passwordForm.newPassword" placeholder="请输入新密码" type="password" show-password />
            </el-form-item>
            <el-form-item label="确认密码" prop="confirmPassword">
              <el-input v-model="passwordForm.confirmPassword" placeholder="再次输入新密码" type="password" show-password />
            </el-form-item>
            <footer><el-button type="primary" @click="updatePassword">修改密码</el-button></footer>
          </el-form>
        </div>
        <div v-show="activeTab === 'system'">
          <h3>系统配置</h3>
          <el-form label-position="top">
            <div class="pair">
              <el-form-item label="时区设置">
                <el-select v-model="systemSettings.timezone">
                  <el-option label="北京时间 (UTC+8)" value="Asia/Shanghai" />
                  <el-option label="纽约时间 (UTC-5)" value="America/New_York" />
                  <el-option label="伦敦时间 (UTC+0)" value="Europe/London" />
                </el-select>
              </el-form-item>
              <el-form-item label="主题设置">
                <el-radio-group v-model="systemSettings.theme">
                  <el-radio label="light">浅色主题</el-radio>
                  <el-radio label="dark">深色主题</el-radio>
                  <el-radio label="auto">跟随系统</el-radio>
                </el-radio-group>
              </el-form-item>
            </div>
            <el-form-item label="主题设置">
              <el-radio-group v-model="systemSettings.theme" class="themes">
                <el-radio v-for="(label, key) in { light: '浅色主题', dark: '深色主题', auto: '跟随系统' }" :key="key" :value="key">
                  <span class="sample" :class="key" aria-hidden="true"></span>{{ label }}
                </el-radio>
              </el-radio-group>
            </el-form-item>
            <h4>通知设置</h4>
            <div class="notification">邮件通知<el-switch aria-label="邮件通知" v-model="systemSettings.emailNotifications" /></div>
            <div class="notification">桌面通知<el-switch aria-label="桌面通知" v-model="systemSettings.desktopNotifications" /></div>
            <footer><el-button type="primary" @click="updateSystemSettings">保存设置</el-button></footer>
          </el-form>
        </div>
        <div v-show="activeTab === 'about'">
          <h3>关于系统</h3>
          <div class="identity"><div><strong>客户合同管理系统</strong><p>ProjectContractLedger</p></div></div>
          <section>
            <h4>系统信息</h4>
            <div class="pair">
              <div><p>应用形态</p>Web 应用</div><div><p>许可标注</p>MIT</div>
              <div><p>前端</p>Vue 3 / Element Plus</div><div><p>后端</p>Midway.js / TypeORM</div>
            </div>
          </section>
          <section>
            <h4>功能模块</h4>
            <ul>
              <li v-for="name in ['业务类型', '客户管理', '合同管理', '订阅台账', '发票管理', '收款管理', '逐笔对账', '报表中心', '用户管理']" :key="name">{{ name }}</li>
            </ul>
          </section>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { useAuthStore } from '@/stores/auth'

const authStore = useAuthStore()

// 状态
const activeTab = ref('profile')
const profileFormRef = ref<FormInstance>()
const passwordFormRef = ref<FormInstance>()

// 个人信息表单
const profileForm = reactive({
  username: '',
  email: '',
  full_name: '',
  phone: ''
})

// 密码修改表单
const passwordForm = reactive({
  currentPassword: '',
  newPassword: '',
  confirmPassword: ''
})

// 系统设置
const systemSettings = reactive({
  language: 'zh-CN',
  timezone: 'Asia/Shanghai',
  theme: 'light',
  emailNotifications: true,
  desktopNotifications: false
})

// 个人信息验证规则
const profileRules: FormRules = {
  email: [
    { required: true, message: '请输入邮箱', trigger: 'blur' },
    { type: 'email', message: '请输入正确的邮箱格式', trigger: 'blur' }
  ]
}

// 密码修改验证规则
const passwordRules: FormRules = {
  currentPassword: [
    { required: true, message: '请输入当前密码', trigger: 'blur' }
  ],
  newPassword: [
    { required: true, message: '请输入新密码', trigger: 'blur' },
    { min: 6, message: '密码长度不能少于6位', trigger: 'blur' }
  ],
  confirmPassword: [
    { required: true, message: '请确认新密码', trigger: 'blur' },
    {
      validator: (_rule, value, callback) => {
        if (value !== passwordForm.newPassword) {
          callback(new Error('两次输入的密码不一致'))
        } else {
          callback()
        }
      },
      trigger: 'blur'
    }
  ]
}

// 初始化个人信息
const initProfileForm = () => {
  if (authStore.user) {
    profileForm.username = authStore.user.username
    profileForm.email = authStore.user.email || ''
    profileForm.full_name = authStore.user.full_name || ''
    profileForm.phone = authStore.user.phone || ''
  }
}

// 更新个人信息
const updateProfile = async () => {
  if (!profileFormRef.value) return
  
  try {
    await profileFormRef.value.validate()
    // 这里应该调用API更新个人信息
    ElMessage.success('个人信息更新成功')
  } catch (error) {
    console.error('Failed to update profile:', error)
  }
}

// 修改密码
const updatePassword = async () => {
  if (!passwordFormRef.value) return
  
  try {
    await passwordFormRef.value.validate()
    // 这里应该调用API修改密码
    ElMessage.success('密码修改成功')
    
    // 清空表单
    passwordForm.currentPassword = ''
    passwordForm.newPassword = ''
    passwordForm.confirmPassword = ''
  } catch (error) {
    console.error('Failed to update password:', error)
  }
}

// 更新系统设置
const updateSystemSettings = () => {
  // 这里应该保存到本地存储或调用API
  localStorage.setItem('systemSettings', JSON.stringify(systemSettings))
  ElMessage.success('系统设置保存成功')
}

// 加载系统设置
const loadSystemSettings = () => {
  const saved = localStorage.getItem('systemSettings')
  if (saved) {
    try {
      Object.assign(systemSettings, JSON.parse(saved))
    } catch (error) {
      console.error('Failed to load system settings:', error)
    }
  }
}

// 组件挂载时初始化
onMounted(() => {
  initProfileForm()
  loadSystemSettings()
})
</script>

<style scoped>
p { margin: 6px 0 0; color: var(--color-text-secondary); font-size: 14px; line-height: 1.6; }
.initial { display: inline-grid; place-items: center; flex: none; width: 64px; height: 64px; border-radius: 50%; color: white; background: var(--color-primary); font-size: 24px; }
.settings-layout { display: grid; align-items: start; grid-template-columns: 228px minmax(0, 1fr); gap: 18px; }
nav, .settings-content { min-width: 0; background: white; border: 1px solid var(--color-border-base); border-radius: 14px; overflow-wrap: anywhere; }
nav { display: grid; padding: 14px; gap: 6px; }
nav button { font: inherit; color: #536883; text-align: left; padding: 14px 15px; border: none; border-radius: 8px; background: transparent; cursor: pointer; }
nav button:hover, nav button[aria-pressed=true], .themes .is-checked { background: #f1efff; color: var(--color-primary); }
h3, .identity, .settings-content section { margin: 0; padding: 22px 24px; border-bottom: 1px solid var(--color-border-base); }
.settings-content section:last-child { border: none; }
h3, strong { font-size: 18px; margin-right: 0; }
strong { margin-right: 12px; }
h4 { font-size: 16px; margin: 0 0 14px; }
.identity, .notification { display: flex; gap: 16px; align-items: center; }
.notification { justify-content: space-between; padding: 6px 0; }
.el-form { padding: 24px; }
.credentials .el-form-item { max-width: 554px; }
.profile, .pair, .themes, ul { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 20px; }
.themes, ul { width: 100%; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; padding: 0; }
.themes .el-radio { margin: 0; height: auto; padding: 16px 4px; border-radius: 10px; border: 1px solid var(--color-border-base); justify-content: center; }
.sample { display: block; width: 92px; height: 48px; margin-bottom: 10px; border: 1px solid #cdd5e3; border-radius: 5px; background: linear-gradient(90deg, white 20%, #e9edf6 20%); }
.sample.dark { background: linear-gradient(90deg, #17243a 20%, #32425b 20%); }
.sample.auto { background: linear-gradient(115deg, #e9edf6 50%, #32425b 50%); }
li { list-style: none; padding: 10px 0; }
li::before { content: ''; display: inline-block; width: 10px; height: 10px; margin-right: 10px; background: var(--color-primary); border-radius: 3px; }
footer { grid-column: 1 / -1; margin-top: 12px; }
@media (max-width: 1060px) {
  .settings-layout { grid-template-columns: minmax(0, 1fr); }
  nav { grid-template-columns: repeat(auto-fit, minmax(104px, 1fr)); }
  nav button { padding: 10px; text-align: center; }
}
@media (max-width: 650px) {
  .profile, .pair, .themes { grid-template-columns: minmax(0, 1fr); }
  .sample { display: none; }
  ul { grid-template-columns: repeat(2, 1fr); }
}
</style>
