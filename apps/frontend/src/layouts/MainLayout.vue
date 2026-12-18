<template>
  <div class="layout-container">
    <!-- 头部 -->
    <div class="layout-header">
      <div class="header-content">
        <router-link to="/dashboard" class="ledger-brand">
          <img src="/ledger.svg" alt=""><span>客户合同管理系统</span>
        </router-link>
        <nav class="crumbs" aria-label="页面路径">
          <button type="button" aria-controls="sidebar" :aria-expanded="!collapsed"
            :aria-label="collapsed ? '展开导航' : '收起导航'" @click="collapsed = !collapsed">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true">
              <rect x="2.5" y="4" width="19" height="16" rx="2.2" /><path d="M9 4v16" />
            </svg>
          </button>
          <template v-if="parentTitle">
            <router-link :to="activeMenu">{{ parentTitle }}</router-link>
            <el-icon><ArrowRight /></el-icon>
          </template>
          <span aria-current="page">{{ pageTitle }}</span>
        </nav>
        <div class="header-right">
          <KitSelector @change="handleKitChange" />

          <el-dropdown @command="handleCommand">
            <button class="user-info" type="button" :aria-label="`用户菜单：${displayName}`">
              <span class="initial">{{ displayName[0] }}</span>
              <span class="username">{{ displayName }}</span>
              <el-icon><ArrowDown /></el-icon>
            </button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="profile">个人资料</el-dropdown-item>
                <el-dropdown-item command="settings">系统设置</el-dropdown-item>
                <el-dropdown-item divided command="logout"
                  >退出登录</el-dropdown-item
                >
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </div>
    </div>

    <!-- 内容区域 -->
    <div class="layout-content">
      <!-- 侧边栏 -->
      <aside id="sidebar" class="layout-sidebar" :class="{ collapsed }" aria-label="主导航">
        <el-menu :default-active="activeMenu" class="sidebar-menu" router>
          <el-menu-item index="/dashboard">
            <el-icon><Grid /></el-icon><span>仪表板</span>
          </el-menu-item>
          <el-menu-item-group title="业务管理">
            <el-menu-item index="/business-categories"><el-icon><Folder /></el-icon>业务类型</el-menu-item>
            <el-menu-item index="/customers"><el-icon><User /></el-icon>客户管理</el-menu-item>
            <el-menu-item index="/contracts"><el-icon><Document /></el-icon>合同管理</el-menu-item>
            <el-menu-item index="/subscriptions"><el-icon><Calendar /></el-icon>订阅台账</el-menu-item>
          </el-menu-item-group>
          <el-menu-item-group title="收款与发票">
            <el-menu-item index="/invoices"><el-icon><Tickets /></el-icon>发票管理</el-menu-item>
            <el-menu-item index="/payments"><el-icon><Wallet /></el-icon>收款管理</el-menu-item>
            <el-menu-item index="/reconciliations"><el-icon><DocumentChecked /></el-icon>逐笔对账</el-menu-item>
            <el-menu-item index="/reports"><el-icon><DataAnalysis /></el-icon>报表中心</el-menu-item>
          </el-menu-item-group>
          <el-menu-item-group title="系统管理">
            <el-menu-item v-if="authStore.isAdmin" index="/user-list"><el-icon><Avatar /></el-icon>用户管理</el-menu-item>
            <el-menu-item v-if="authStore.isAdmin" index="/kits"><el-icon><Files /></el-icon>套账管理</el-menu-item>
            <el-menu-item index="/settings"><el-icon><Setting /></el-icon>系统设置</el-menu-item>
          </el-menu-item-group>
        </el-menu>
        <div class="sidebar-footer">合同台账 · 第二版</div>
      </aside>

      <!-- 主内容区域 -->
      <main class="layout-main">
        <el-empty v-if="management && !authStore.isAdmin" description="仅管理员可访问此页面" />
        <el-empty v-else-if="!management && !kitStore.currentKitId && route.name !== 'Settings' && route.name !== 'Reports'"
          :description="kitStore.isLoading ? '正在加载套账' : '暂无可访问的启用套账，请联系管理员授权'">
          <el-button v-if="authStore.isAdmin" type="primary" @click="router.push('/kits')">管理套账</el-button>
          <el-button :loading="kitStore.isLoading" @click="retryKits">重新加载</el-button>
        </el-empty>
        <router-view v-else v-slot="{ Component, route }">
          <transition :name="typeof route.meta.transition === 'string' ? route.meta.transition : 'fade'" mode="out-in">
            <component :is="Component" :key="`${kitStore.currentKitId}:${route.path}`" />
          </transition>
        </router-view>
      </main>
    </div>

    <!-- 移动端底部导航 -->
    <MobileBottomNav />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useRouter, useRoute } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import { useAuthStore } from "@/stores/auth";
import { useKitStore } from "@/stores/kit";
import MobileBottomNav from "@/components/MobileBottomNav.vue";
import KitSelector from "@/components/KitSelector.vue";

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const kitStore = useKitStore();
const management = computed(() => /^\/(kits|user-list)(\/|$)/.test(route.path));
const retryKits = async () => {
  if (authStore.user) await kitStore.refreshKits(authStore.user.id);
};

// 计算属性
const activeMenu = computed(() => route.path.split("/").slice(0, 2).join("/") || route.path);
const collapsed = ref(false);
const displayName = computed(() => authStore.user?.full_name || authStore.user?.username || '用户');
const pageTitle = computed(() => {
  if (route.path === '/dashboard') {
    if (route.query.view === 'tasks') return '待处理事项';
    if (route.query.view === 'preview') return '企业微信提醒预览';
  }
  return route.meta.title;
});
const parentTitle = computed(() => {
  if (route.path !== activeMenu.value) return router.resolve(activeMenu.value).meta.title;
  return pageTitle.value !== route.meta.title ? route.meta.title : '';
});

const kitRouteFallbackMap: Record<string, string> = {
  CustomerDetail: "/customers",
  CustomerEdit: "/customers",
  ContractDetail: "/contracts",
  ContractEdit: "/contracts",
  InvoiceDetail: "/invoices",
  InvoiceEdit: "/invoices",
  PaymentDetail: "/payments",
  PaymentEdit: "/payments",
  ReconciliationDetail: "/reconciliations",
  SubscriptionDetail: "/subscriptions",
};

const handleKitChange = async (kitId: number) => {
  if (kitStore.switchKit(kitId)) {
    ElMessage.success(`已切换到套账：${kitStore.currentKit?.name}`);

    const routeName = route.name ? String(route.name) : "";
    const fallbackPath = kitRouteFallbackMap[routeName];
    if (fallbackPath && route.path !== fallbackPath) {
      try {
        await router.replace(fallbackPath);
      } catch (error) {
        console.error("Route fallback failed on kit switch:", error);
      }
    }

    // 立即强制刷新页面，避免显示混合状态
    window.location.reload();
  }
};

// 处理用户菜单命令
const handleCommand = async (command: string) => {
  switch (command) {
    case "profile":
      ElMessage.info("个人资料功能开发中");
      break;
    case "settings":
      router.push("/settings");
      break;
    case "logout":
      try {
        await ElMessageBox.confirm("确定要退出登录吗？", "提示", {
          confirmButtonText: "确定",
          cancelButtonText: "取消",
          type: "warning",
        });
        authStore.logout();
        router.push("/login");
        ElMessage.success("已退出登录");
      } catch {
        // 用户取消
      }
      break;
  }
};
</script>

<style scoped>
.layout-container {
  --sidebar-width: 227px;
  --gutter: 32px;
}
.layout-header {
  background: white;
  border-bottom: 1px solid var(--color-border-base);
}
.header-content, .header-right, .user-info, .crumbs {
  display: flex;
  align-items: center;
}
.header-content { height: 67px; padding-right: 30px; }
.ledger-brand { width: var(--sidebar-width); padding-left: 22px; text-decoration: none; }
.crumbs { margin-left: var(--gutter); color: var(--color-text-secondary); gap: 12px; }
.crumbs button {
  border: none;
  border-radius: 6px;
  cursor: pointer;
  background: transparent;
  color: inherit;
  padding: 7px;
  margin-left: -7px;
  display: grid;
  place-items: center;
}
.crumbs button:hover { color: var(--color-primary); background: var(--color-bg-active); }
.crumbs button + * { border-left: 1px solid var(--color-border-base); padding-left: 18px; }
.crumbs a { color: inherit; text-decoration: none; }
.crumbs a:hover { color: var(--color-primary); }
.crumbs span { color: #233955; font-weight: 500; }
.header-right { margin-left: auto; gap: 21px; }
.user-info {
  border: 0;
  background: transparent;
  font-size: 14px;
  gap: 10px;
  padding-left: 21px;
  border-left: 1px solid var(--color-border-base);
  color: var(--color-text-primary);
  font-weight: 500;
  cursor: pointer;
}
.user-info:hover { color: var(--color-primary); }
.initial {
  display: grid;
  place-items: center;
  width: 33px;
  height: 33px;
  border-radius: 50%;
  font-size: 15px;
  font-weight: 600;
  color: #5537d7;
  background: #eee9ff;
}
.username { max-width: 10em; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.layout-content { min-height: 0; }
.layout-sidebar {
  flex: 0 0 var(--sidebar-width);
  border-right: 1px solid var(--color-border-base);
  display: flex;
  flex-direction: column;
  padding: 24px 15px 20px;
}
.sidebar-menu { border: none; background: transparent; }
.sidebar-menu :deep(.el-menu-item-group__title) {
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 1.4px;
  color: var(--color-text-secondary);
  padding: 20px 17px 10px;
}
.sidebar-menu :deep(.el-menu-item) {
  height: 45px;
  line-height: 45px;
  border-radius: 9px;
  padding: 0 17px;
  margin-bottom: 4px;
  color: #405572;
  font-weight: 500;
  font-size: 15px;
}
.sidebar-menu :deep(.el-menu-item .el-icon) { width: 19px; font-size: 18px; margin-right: 15px; color: #667b97; }
.sidebar-menu :deep(.el-menu-item.is-active) { background: var(--color-bg-active); font-weight: 600; }
.sidebar-menu :deep(.el-menu-item.is-active), .sidebar-menu :deep(.is-active .el-icon) { color: var(--color-primary); }
.sidebar-menu :deep(.el-menu-item.is-active::before) {
  content: '';
  position: absolute;
  left: 0;
  height: 20px;
  width: 3px;
  background: currentColor;
  border-radius: 3px;
}
.sidebar-footer { margin: auto 14px 0; padding-top: 18px; font-size: 12px; color: var(--color-text-secondary); }
.sidebar-footer::before {
  content: '';
  display: inline-block;
  width: 6px;
  height: 6px;
  margin: 0 9px 2px 0;
  background: #b6a5f6;
  border-radius: 50%;
}
.layout-main { min-width: 0; padding: 27px var(--gutter) 32px; }
@media (min-width: 768px) {
  .layout-sidebar.collapsed { display: none; }
}
@media (max-height: 900px) {
  .layout-sidebar { padding-block: 15px; }
  .sidebar-menu :deep(.el-menu-item) { height: 39px; line-height: 39px; }
  .sidebar-menu :deep(.el-menu-item-group__title) { padding-block: 12px 6px; }
}
@media (max-width: 1150px) {
  .layout-container { --sidebar-width: 198px; --gutter: 20px; }
  .ledger-brand { padding-left: 14px; font-size: 16px; gap: 7px; }
  .header-content { padding-right: 16px; }
  .header-right { gap: 12px; }
  .user-info { padding-left: 12px; }
  .username { max-width: 6em; }
}
@media (max-width: 960px) {
  .username, .crumbs a, .crumbs .el-icon { display: none; }
}
@media (max-width: 767px) {
  .layout-sidebar, .crumbs { display: none; }
  .layout-main { padding: 16px; }
  .header-content { padding: 0 12px; height: 63px; gap: 8px; }
  .ledger-brand { min-width: 0; padding: 0; }
  .ledger-brand span { overflow: hidden; text-overflow: ellipsis; }
}
@media (max-width: 480px) {
  .ledger-brand { width: auto; }
  .ledger-brand span { display: none; }
}

.layout-main::-webkit-scrollbar {
  width: 6px;
}

.layout-main::-webkit-scrollbar-track {
  background: transparent;
}

.layout-main::-webkit-scrollbar-thumb {
  background: var(--color-border-base, #e3e8ee);
  border-radius: 3px;
}

.layout-main::-webkit-scrollbar-thumb:hover {
  background: var(--color-text-muted, #64748d);
}

.fade-enter-active,
.fade-leave-active {
  transition:
    opacity 0.2s ease,
    transform 0.2s ease;
}

.fade-enter-from {
  opacity: 0;
  transform: translateY(6px);
}

.fade-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

.slide-left-enter-active,
.slide-left-leave-active,
.slide-right-enter-active,
.slide-right-leave-active {
  transition:
    opacity 0.2s ease,
    transform 0.2s ease;
}

.slide-left-enter-from {
  opacity: 0;
  transform: translateX(20px);
}

.slide-left-leave-to {
  opacity: 0;
  transform: translateX(-20px);
}

.slide-right-enter-from {
  opacity: 0;
  transform: translateX(-20px);
}

.slide-right-leave-to {
  opacity: 0;
  transform: translateX(20px);
}

.scale-enter-active,
.scale-leave-active {
  transition:
    opacity 0.2s ease,
    transform 0.2s ease;
}

.scale-enter-from {
  opacity: 0;
  transform: scale(0.97);
}

.scale-leave-to {
  opacity: 0;
  transform: scale(1.03);
}

@media (max-width: 767px) {
  .layout-main {
    padding-bottom: calc(112px + env(safe-area-inset-bottom));
    scroll-padding-bottom: calc(96px + env(safe-area-inset-bottom));
  }
}
</style>
