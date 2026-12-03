import {
  IconBarChart,
  IconBook,
  IconEdit,
  IconHome,
  IconList,
  IconPen,
  IconSettings,
} from '@arco-design/web-vue/es/icon'
import type { Component } from 'vue'

export interface NavigationItem {
  key: string
  label: string
  to: string
  icon?: Component
}

/** Calm appbar: the learning loop stays one click away on every page. */
export const topNavigation: NavigationItem[] = [
  { key: 'home', label: '首页', to: '/' },
  { key: 'questions', label: '错题本', to: '/questions' },
  { key: 'create', label: '录入错题', to: '/questions/new' },
  { key: 'practice', label: '练习', to: '/practice' },
  { key: 'stats', label: '学习统计', to: '/stats' },
  { key: 'tasks', label: '任务中心', to: '/tasks' },
]

/** Mobile thumb bar mirrors the full primary navigation. */
export const mobileNavigation: NavigationItem[] = [
  { key: 'home', label: '首页', to: '/', icon: IconHome },
  { key: 'questions', label: '错题', to: '/questions', icon: IconBook },
  { key: 'create', label: '录入', to: '/questions/new', icon: IconEdit },
  { key: 'practice', label: '练习', to: '/practice', icon: IconPen },
  { key: 'stats', label: '统计', to: '/stats', icon: IconBarChart },
  { key: 'tasks', label: '任务', to: '/tasks', icon: IconList },
]

/** Account dropdown entries; kept out of the primary appbar nav. */
export const accountNavigation: NavigationItem[] = [
  { key: 'settings', label: '个人设置', to: '/settings', icon: IconSettings },
]
