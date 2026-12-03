import { createRouter, createWebHistory } from 'vue-router'
import AppShell from '../components/layout/AppShell.vue'
import { useAuthStore } from '../stores/auth'
import { pinia } from '../stores'
import { resolveAuthGuard } from '../utils/authGuard'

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
          meta: { title: '错题本', navKey: 'questions', navTrail: true, requiresAuth: true },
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
          meta: { title: '错题详情', navKey: 'questions', navTrail: true, requiresAuth: true },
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
          meta: { title: '练习', navKey: 'practice', navTrail: true, requiresAuth: true },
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
  const decision = resolveAuthGuard(
    {
      isAuthenticated: auth.isAuthenticated,
      mustChangePassword: auth.mustChangePassword,
      tempPasswordExpiresAt: auth.tempPasswordExpiresAt,
    },
    {
      name: typeof to.name === 'string' ? to.name : null,
      fullPath: to.fullPath,
      requiresAuth: Boolean(to.meta.requiresAuth),
    },
  )

  if (decision.logout) auth.logout()
  return decision.redirect ?? true
})

router.afterEach((to) => {
  document.title = to.meta.title
    ? `${to.meta.title} · Bababoi Learning Machine`
    : 'Bababoi Learning Machine'
})

export default router
