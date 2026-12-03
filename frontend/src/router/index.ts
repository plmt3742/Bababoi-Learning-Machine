import { createRouter, createWebHistory } from 'vue-router'
import AppShell from '../components/layout/AppShell.vue'
import { useAuthStore } from '../stores/auth'
import { pinia } from '../stores'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  scrollBehavior: (to, from, savedPosition) => {
    if (savedPosition) return savedPosition
    // 只改 query（筛选、排序、分页）时保持当前位置，避免选书/输入搜索时跳回页首。
    if (to.path === from.path) return false
    return { top: 0 }
  },
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('../views/LoginView.vue'),
      meta: { title: '登录' },
    },
    {
      path: '/forgot-password',
      name: 'forgot-password',
      component: () => import('../views/ForgotPasswordView.vue'),
      meta: { title: '找回密码' },
    },
    {
      path: '/',
      component: AppShell,
      children: [
        {
          path: '',
          name: 'home',
          component: () => import('../views/HomeView.vue'),
          meta: { title: '学习首页', navKey: 'home', requiresAuth: true },
        },
        {
          path: 'questions',
          name: 'questions',
          component: () => import('../views/QuestionListView.vue'),
          meta: { title: '错题本', navKey: 'questions', requiresAuth: true },
        },
        {
          path: 'questions/new',
          name: 'question-new',
          component: () => import('../views/QuestionCreateView.vue'),
          meta: { title: '录入错题', navKey: 'create', requiresAuth: true },
        },
        {
          path: 'questions/print',
          name: 'question-print',
          component: () => import('../views/QuestionPrintView.vue'),
          meta: { title: '打印巩固卷', navKey: 'questions', requiresAuth: true },
        },
        {
          path: 'tasks',
          name: 'tasks',
          component: () => import('../views/TaskCenterView.vue'),
          meta: { title: '任务中心', navKey: 'tasks', requiresAuth: true },
        },
        {
          path: 'questions/:id',
          name: 'question-detail',
          component: () => import('../views/QuestionDetailView.vue'),
          meta: { title: '错题详情', navKey: 'questions', requiresAuth: true },
        },
        {
          path: 'questions/:id/edit',
          name: 'question-edit',
          component: () => import('../views/QuestionCreateView.vue'),
          meta: { title: '编辑错题', navKey: 'questions', requiresAuth: true },
        },
        {
          path: 'practice/:id?',
          name: 'practice',
          component: () => import('../views/PracticeView.vue'),
          meta: { title: '练习', navKey: 'practice', requiresAuth: true },
        },
        {
          path: 'stats',
          name: 'stats',
          component: () => import('../views/StatsView.vue'),
          meta: { title: '学习统计', navKey: 'stats', requiresAuth: true },
        },
        {
          path: 'settings',
          name: 'settings',
          component: () => import('../views/SettingsView.vue'),
          meta: { title: '设置', requiresAuth: true },
        },
        {
          path: ':pathMatch(.*)*',
          name: 'not-found',
          component: () => import('../views/NotFoundView.vue'),
          meta: { title: '页面不存在', requiresAuth: true },
        },
      ],
    },
  ],
})

router.beforeEach((to) => {
  const auth = useAuthStore(pinia)

  if (to.meta.requiresAuth && !auth.isAuthenticated) {
    return {
      name: 'login',
      query: { redirect: to.fullPath },
    }
  }

  // FE-040: /auth/me is exempt from the temporary-password gate, so an expired
  // temporary password must be detected here before the change-password form.
  if (auth.isAuthenticated && auth.tempPasswordExpired) {
    auth.logout()
    return { name: 'login', query: { notice: 'temp-password-expired' } }
  }

  if (auth.isAuthenticated && to.name === 'login') {
    return auth.mustChangePassword
      ? { name: 'settings', query: { password: 'change' } }
      : { name: 'home' }
  }

  // FE-040: while a temporary password is active the backend only allows
  // /auth/me, /auth/change-password and /auth/logout. Send every authenticated
  // page to the password section of settings, keeping the token alive.
  if (auth.isAuthenticated && auth.mustChangePassword) {
    if (to.name === 'settings') return true
    return { name: 'settings', query: { password: 'change' } }
  }

  // A signed-in account has no use for the public recovery form.
  if (auth.isAuthenticated && to.name === 'forgot-password') {
    return { name: 'home' }
  }

  return true
})

router.afterEach((to) => {
  document.title = to.meta.title
    ? `${to.meta.title} · Bababoi Learning Machine`
    : 'Bababoi Learning Machine'
})

export default router
