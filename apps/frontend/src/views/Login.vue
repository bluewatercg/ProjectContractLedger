<template>
  <main class="login-container">
    <aside class="poster">
      <div class="ledger-brand"><img src="/ledger.svg" alt="">客户合同管理系统</div>
      <div class="poster-body">
        <h2>合同与回款，<br>在同一本台账里。</h2>
        <p>从签约、分期开票到每一笔到账，随时核对合同进度。</p>
        <div class="sample" aria-hidden="true">
          <div class="sample-title">
            <el-icon><Document /></el-icon>设备运维服务合同
            <span>履约中</span>
          </div>
          <p>合同总额</p>
          <strong>¥100,000.00</strong>
          <div class="rates">
            <div>开票率<b>70%</b><div class="track"></div></div>
            <div>已开票回款率<b>71.43%</b><div class="track"></div></div>
          </div>
          <div class="receipt">
            <el-icon><CircleCheck /></el-icon>
            <div>首期款已收清 · 2 笔<strong>¥50,000.00</strong></div>
          </div>
        </div>
      </div>
      <small>第二版 · 示例数据</small>
    </aside>
    <div class="login-card">
      <h1>登录</h1>
      <p class="login-subtitle">使用您的账号进入合同工作台</p>
      <el-form
        ref="loginFormRef"
        :model="loginForm"
        :rules="loginRules"
        class="login-form"
        label-position="top"
        hide-required-asterisk
        @submit.prevent="handleLogin"
      >
        <el-form-item label="用户名" prop="username">
          <el-input
            v-model="loginForm.username"
            autocomplete="username"
            placeholder="用户名"
            size="large"
            prefix-icon="User"
          />
        </el-form-item>
        
        <el-form-item label="密码" prop="password">
          <el-input
            v-model="loginForm.password"
            type="password"
            autocomplete="current-password"
            placeholder="密码"
            size="large"
            prefix-icon="Lock"
            show-password
          />
        </el-form-item>
        
        <el-checkbox v-model="rememberMe">记住登录状态</el-checkbox>
        <el-button type="primary" native-type="submit" :loading="isLoading" class="login-button">
          {{ isLoading ? '登录中...' : '登录' }}
        </el-button>
      </el-form>
      
      <div class="login-footer">
        还没有账号？<button type="button" @click="showRegister = true">立即注册</button>
      </div>
    </div>
    
    <!-- 注册对话框 -->
    <el-dialog
      v-model="showRegister"
      title="用户注册"
      width="min(626px, 94vw)"
      align-center
    >
      <el-form
        ref="registerFormRef"
        :model="registerForm"
        :rules="registerRules"
        label-position="top"
        class="register-form"
      >
        <el-form-item label="用户名" prop="username">
          <el-input v-model="registerForm.username" />
        </el-form-item>
        
        <el-form-item label="邮箱" prop="email">
          <el-input v-model="registerForm.email" type="email" />
        </el-form-item>
        
        <el-form-item label="密码" prop="password">
          <el-input v-model="registerForm.password" type="password" show-password />
        </el-form-item>
        
        <el-form-item label="确认密码" prop="confirmPassword">
          <el-input v-model="registerForm.confirmPassword" type="password" show-password />
        </el-form-item>
        
        <el-form-item label="姓名" prop="full_name">
          <el-input v-model="registerForm.full_name" />
        </el-form-item>
        
        <el-form-item label="电话" prop="phone">
          <el-input v-model="registerForm.phone" />
        </el-form-item>
      </el-form>
      
      <template #footer>
        <el-button @click="showRegister = false">取消</el-button>
        <el-button type="primary" :loading="isRegistering" @click="handleRegister">
          {{ isRegistering ? '注册中...' : '注册' }}
        </el-button>
      </template>
    </el-dialog>
  </main>
</template>

<script setup lang="ts">
import { reactive, ref, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import type { LoginDto, RegisterDto } from '@/api/types'

const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()

// 表单引用
const loginFormRef = ref<FormInstance>()
const registerFormRef = ref<FormInstance>()

// 状态
const isLoading = ref(false)
const isRegistering = ref(false)
const showRegister = ref(false)
const rememberMe = ref(false)

// 登录表单
const loginForm = reactive<LoginDto>({
  username: '',
  password: ''
})

// 注册表单
const registerForm = reactive<RegisterDto & { confirmPassword: string }>({
  username: '',
  email: '',
  password: '',
  confirmPassword: '',
  full_name: '',
  phone: ''
})

// 登录表单验证规则
const loginRules: FormRules = {
  username: [
    { required: true, message: '请输入用户名', trigger: 'blur' },
    { min: 3, max: 50, message: '用户名长度在 3 到 50 个字符', trigger: 'blur' },
    { pattern: /^[a-zA-Z0-9_]+$/, message: '用户名只能包含字母、数字和下划线', trigger: 'blur' }
  ],
  password: [
    { required: true, message: '请输入密码', trigger: 'blur' },
    { min: 6, message: '密码长度不能少于 6 个字符', trigger: 'blur' }
  ]
}

// 注册表单验证规则
const registerRules: FormRules = {
  username: [
    { required: true, message: '请输入用户名', trigger: 'blur' },
    { min: 3, max: 50, message: '用户名长度在 3 到 50 个字符', trigger: 'blur' },
    { pattern: /^[a-zA-Z0-9_]+$/, message: '用户名只能包含字母、数字和下划线', trigger: 'blur' }
  ],

  password: [
    { required: true, message: '请输入密码', trigger: 'blur' },
    { min: 6, message: '密码长度不能少于 6 个字符', trigger: 'blur' },
    { pattern: /^(?=.*[a-zA-Z])(?=.*\d)/, message: '密码必须包含字母和数字', trigger: 'blur' }
  ],
  confirmPassword: [
    { required: true, message: '请确认密码', trigger: 'blur' },
    {
      validator: (_rule, value, callback) => {
        if (value !== registerForm.password) {
          callback(new Error('两次输入密码不一致'))
        } else {
          callback()
        }
      },
      trigger: 'blur'
    }
  ],
  full_name: [
    { max: 50, message: '姓名长度不能超过 50 个字符', trigger: 'blur' }
  ],
  phone: [
    { pattern: /^1[3-9]\d{9}$/, message: '请输入正确的手机号码', trigger: 'blur' }
  ]
}

// 处理登录
const handleLogin = async () => {
  if (!loginFormRef.value || isLoading.value) return

  try {
    await loginFormRef.value.validate()
    isLoading.value = true

    await authStore.login(loginForm)

    // 如果选择记住登录状态，设置更长的过期时间
    if (rememberMe.value) {
      localStorage.setItem('rememberMe', 'true')
    } else {
      localStorage.removeItem('rememberMe')
    }

    ElMessage.success('登录成功')

    // 重定向到目标页面或仪表板
    const redirect = route.query.redirect as string
    router.push(redirect || '/dashboard')
  } catch (error) {
    console.error('Login failed:', error)
    ElMessage.error((error instanceof Error && error.message) || '登录失败，请检查用户名和密码')
  } finally {
    isLoading.value = false
  }
}

// 处理注册
const handleRegister = async () => {
  if (!registerFormRef.value) return

  try {
    await registerFormRef.value.validate()
    isRegistering.value = true

    const { confirmPassword, ...registerData } = registerForm
    await authStore.register(registerData)

    ElMessage.success('注册成功，请登录')
    showRegister.value = false

    // 将注册的用户名填入登录表单
    loginForm.username = registerData.username
    loginForm.password = ''

    // 清空注册表单
    Object.assign(registerForm, {
      username: '',
      email: '',
      password: '',
      confirmPassword: '',
      full_name: '',
      phone: ''
    })

    // 重置注册表单验证状态
    registerFormRef.value?.resetFields()
  } catch (error) {
    console.error('Register failed:', error)
    ElMessage.error((error instanceof Error && error.message) || '注册失败，请检查输入信息')
  } finally {
    isRegistering.value = false
  }
}

// 页面初始化
onMounted(() => {
  // 检查是否有记住登录状态
  const remembered = localStorage.getItem('rememberMe')
  if (remembered === 'true') {
    rememberMe.value = true
  }

  // 如果已经登录，直接跳转到仪表板
  if (authStore.isAuthenticated) {
    const redirect = route.query.redirect as string
    router.push(redirect || '/dashboard')
  }
})
</script>

<style scoped>
.login-container {
  min-height: 100vh;
  display: grid;
  grid-template-columns: 54% 46%;
  background: white;
}
.poster {
  position: relative;
  display: grid;
  align-content: center;
  padding: 108px 0 154px;
  background: linear-gradient(149deg, #f9f8ff, #eeebff 56%, #e6e2ff);
}
.poster::before {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: 47%;
  background: url('/ledger-wave.svg') center / 100% 100% no-repeat;
  opacity: .57;
}
.ledger-brand, .poster small { position: absolute; left: 7%; }
.ledger-brand { top: 5%; }
.poster small { bottom: 4%; color: #746e9e; font-size: 13px; }
.poster-body { width: min(76%, 576px); margin: 0 auto; position: relative; }
.poster h2 { font-size: clamp(32px, 3vw, 43px); line-height: 1.45; letter-spacing: 1px; color: #241c53; }
.poster-body > p { font-size: 16px; line-height: 1.9; color: #554e79; margin-top: 18px; }
.sample {
  position: relative;
  width: 92%;
  margin-top: clamp(36px, 7vh, 69px);
  padding: 27px 30px 44px;
  background: white;
  border: 1px solid #e0dbfd;
  border-radius: 18px;
  box-shadow: 0 14px 55px #352d8414;
  color: var(--color-text-secondary);
}
.sample-title, .receipt { display: flex; align-items: center; gap: 11px; }
.sample-title { font-size: 16px; font-weight: 500; color: var(--color-text-primary); margin-bottom: 24px; }
.sample .el-icon { width: 34px; height: 34px; font-size: 18px; background: var(--color-bg-active); border-radius: 9px; color: var(--color-primary); }
.sample-title span { margin-left: auto; font-size: 12px; padding: 4px 9px; border-radius: 6px; }
.sample-title span, .receipt .el-icon { color: #008364; background: #e5f7f0; }
.sample-title span::before { content: ''; display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: currentColor; margin: 0 7px 2px 0; }
.sample > strong { display: block; margin: 9px 0 25px; font-size: 33px; color: var(--color-text-primary); letter-spacing: -.5px; }
.rates { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
.rates > div { --rate: 70%; --tone: var(--color-primary); }
.rates > div + div { --rate: 71.43%; --tone: var(--color-success); }
.rates b { color: var(--tone); float: right; }
.track { height: 8px; border-radius: 4px; margin-top: 14px; background: #eef1f6; }
.track::before { content: ''; display: block; width: var(--rate); height: 100%; background: var(--tone); border-radius: inherit; }
.receipt {
  position: absolute;
  right: -9%;
  bottom: -77px;
  background: white;
  border: 1px solid #e6e6fe;
  border-radius: 15px;
  padding: 18px 24px;
  gap: 18px;
  box-shadow: 0 14px 55px #39219622;
  font-size: 12px;
}
.receipt .el-icon { border-radius: 50%; }
.receipt strong { display: block; color: var(--color-success); font-size: 20px; margin-top: 3px; }
.login-card { align-self: center; margin: 0 auto; width: min(382px, 82%); padding: 32px 0; }
.login-card h1 { font-size: 32px; line-height: 1.4; letter-spacing: .7px; }
.login-subtitle { color: var(--color-text-secondary); margin: 12px 0 38px; font-size: 15px; }
.login-form :deep(.el-form-item) { margin-bottom: 24px; }
.login-form :deep(.el-form-item__label) { font-size: 15px; margin-bottom: 10px; }
.login-form :deep(.el-input__wrapper) { min-height: 49px; padding: 0 15px; border-radius: 10px; }
.login-form :deep(.el-input__inner) { font-size: 15px; }
.login-form :deep(.el-input__icon) { font-size: 18px; }
.login-form :deep(.el-checkbox) { margin: -4px 0 26px; }
.login-button { width: 100%; height: 48px; border-radius: 10px; letter-spacing: .35em; padding-left: calc(19px + .35em); font-size: 16px; }
.login-footer { text-align: center; margin-top: 24px; color: var(--color-text-secondary); }
.login-footer button { margin-left: 10px; font-size: inherit; color: var(--color-primary); font-weight: 600; border: 0; background: none; cursor: pointer; }
.login-footer button:hover { text-decoration: underline; }
.register-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 20px; }
@media (max-width: 960px) {
  .login-container { grid-template-columns: 100%; grid-template-rows: auto 1fr; }
  .poster { padding: 24px 9%; background: white; }
  .poster-body, .poster::before, .poster small { display: none; }
  .ledger-brand { position: static; }
  .login-card { padding-bottom: 80px; }
}
@media (max-width: 560px) {
  .register-form { grid-template-columns: minmax(0, 1fr); }
}
</style>
