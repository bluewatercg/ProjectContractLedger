<template>
  <div class="page-container">
    <div class="page-header">
      <h2 class="page-title">{{ isEdit ? '编辑客户' : '新建客户' }}</h2>
      <el-button @click="goBack">返回客户列表</el-button>
    </div>
    
    <div class="customer-layout">
      <el-form
        ref="formRef"
        :model="form"
        :rules="rules"
        label-position="top"
        v-loading="loading"
      >
        <h3>基本信息</h3>
        <el-form-item label="客户名称" prop="name">
          <el-input v-model="form.name" placeholder="请输入客户名称" />
        </el-form-item>
        
        <el-form-item label="联系人" prop="contact_person">
          <el-input v-model="form.contact_person" placeholder="请输入联系人姓名" />
        </el-form-item>
        
        <el-form-item label="电话" prop="phone">
          <el-input v-model="form.phone" placeholder="请输入联系电话" />
        </el-form-item>
        
        <el-form-item label="邮箱" prop="email">
          <el-input v-model="form.email" placeholder="请输入邮箱地址" />
        </el-form-item>
        
        <el-form-item class="wide" label="联系地址" prop="address">
          <el-input
            v-model="form.address"
            type="textarea"
            :rows="3"
            placeholder="请输入详细地址"
          />
        </el-form-item>
        
        <h3>开票信息</h3>
        <el-form-item class="wide" label="纳税人识别号" prop="tax_number">
          <el-input v-model="form.tax_number" placeholder="请输入税务登记号" />
        </el-form-item>
        
        <el-form-item label="银行账户" prop="bank_account">
          <el-input v-model="form.bank_account" placeholder="请输入银行账户" />
        </el-form-item>
        
        <el-form-item label="开户银行" prop="bank_name">
          <el-input v-model="form.bank_name" placeholder="请输入开户银行" />
        </el-form-item>
        
        <h3>备注</h3>
        <el-form-item class="wide" label="客户备注" prop="notes">
          <el-input
            v-model="form.notes"
            type="textarea"
            :rows="4"
            placeholder="请输入备注信息"
          />
        </el-form-item>
        
        <div class="form-actions">
          <el-button @click="goBack">取消</el-button>
          <el-button type="primary" :loading="submitting" @click="handleSubmit">
            {{ submitting ? '保存中...' : isEdit ? '保存修改' : '创建客户' }}
          </el-button>
        </div>
      </el-form>
      <aside>
        <section>
          <h3>客户名片</h3>
          <strong>{{ form.name || '待填写客户名称' }}</strong>
          <p>联系人　{{ form.contact_person || '-' }}</p>
          <p>{{ form.phone }}　{{ form.email }}</p>
        </section>
        <section>
          <h3>填写提示</h3>
          <p>合作状态随关联合同自动更新。</p>
          <p>开票资料请按客户提供的开票信息核对。</p>
        </section>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted, computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { customerApi } from '@/api'
import type { CreateCustomerDto, UpdateCustomerDto } from '@/api/types'

const router = useRouter()
const route = useRoute()

// 表单引用
const formRef = ref<FormInstance>()

// 状态
const loading = ref(false)
const submitting = ref(false)

// 计算属性
const isEdit = computed(() => !!route.params.id)
const customerId = computed(() => Number(route.params.id))

// 表单数据
const form = reactive<CreateCustomerDto>({
  name: '',
  contact_person: '',
  phone: '',
  email: '',
  address: '',
  tax_number: '',
  bank_account: '',
  bank_name: '',
  notes: '',
})

// 验证规则
const rules: FormRules = {
  name: [
    { required: true, message: '请输入客户名称', trigger: 'blur' }
  ],
  email: [
    { type: 'email', message: '请输入正确的邮箱地址', trigger: 'blur' }
  ],
}

// 获取客户详情（编辑模式）
const fetchCustomer = async () => {
  if (!isEdit.value) return
  
  try {
    loading.value = true
    const response = await customerApi.getCustomerById(customerId.value)
    
    if (response.success && response.data) {
      const customer = response.data
      for (const key of Object.keys(form) as (keyof CreateCustomerDto)[]) {
        Object.assign(form, { [key]: customer[key] ?? '' })
      }
    }
  } catch (error) {
    console.error('Failed to fetch customer:', error)
    ElMessage.error('获取客户信息失败')
  } finally {
    loading.value = false
  }
}

// 提交表单
const handleSubmit = async () => {
  if (!formRef.value) return
  
  try {
    await formRef.value.validate()
    submitting.value = true
    
    let response
    if (isEdit.value) {
      response = await customerApi.updateCustomer(customerId.value, form as UpdateCustomerDto)
    } else {
      response = await customerApi.createCustomer(form)
    }
    
    if (response.success) {
      ElMessage.success(isEdit.value ? '更新成功' : '创建成功')
      router.push('/customers')
    }
  } catch (error) {
    console.error('Failed to submit form:', error)
  } finally {
    submitting.value = false
  }
}

// 返回上一页
const goBack = () => {
  router.go(-1)
}

// 组件挂载时获取数据
onMounted(() => {
  if (isEdit.value) {
    fetchCustomer()
  }
})
</script>

<style scoped>
.customer-layout { display:grid; grid-template-columns:minmax(0,1fr) 28%; gap:20px; align-items:start; }
.el-form, section { background: var(--color-bg-container); border: 1px solid var(--color-border-base); border-radius: 14px; padding:22px; overflow-wrap:anywhere; }
.el-form { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); column-gap:20px; }
h3, .wide, .form-actions { grid-column:1/-1; }
h3 { font-size:17px; margin:0 0 18px; }
.el-form h3:not(:first-child), .form-actions { border-top:1px solid var(--color-border-base); padding-top:18px; }
.form-actions { text-align:right; }
section { margin-bottom:16px; }
p { color:var(--color-text-secondary); line-height:1.8; font-size:14px; }
@media(max-width:850px) { .customer-layout,.el-form { grid-template-columns:minmax(0,1fr); } }
</style>
