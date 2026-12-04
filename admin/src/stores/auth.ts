import { defineStore } from 'pinia'
import { adminLogin, adminLogout, adminMe } from '../api/admin'
import type { AdminProfile } from '../types'

export const useAdminAuth = defineStore('admin-auth', {
  state: () => ({
    user: null as AdminProfile | null,
    sessionChecked: false,
  }),
  getters: {
    isAuthenticated: (state): boolean => Boolean(state.user),
  },
  actions: {
    applySession(profile: AdminProfile): void {
      this.user = profile
      this.sessionChecked = true
    },
    clear(): void {
      this.user = null
      this.sessionChecked = true
    },
    async login(username: string, password: string): Promise<void> {
      const result = await adminLogin(username.trim(), password)
      if (result.user.role !== 'admin') {
        throw new Error('该账号没有管理端权限')
      }
      this.applySession(result.user)
    },
    async ensureSession(): Promise<boolean> {
      if (this.sessionChecked) return Boolean(this.user)
      this.sessionChecked = true
      try {
        const profile = await adminMe()
        if (profile.role !== 'admin') {
          this.clear()
          return false
        }
        this.applySession(profile)
        return true
      } catch {
        this.clear()
        return false
      }
    },
    async logout(): Promise<void> {
      try {
        await adminLogout()
      } catch (cause) {
        console.warn('管理端退出接口调用失败，已清理本地会话', cause)
      }
      this.clear()
    },
  },
})
