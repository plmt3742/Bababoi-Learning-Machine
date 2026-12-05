<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { FieldRule, FormInstance } from '@arco-design/web-vue'
import { IconLock, IconUser } from '@arco-design/web-vue/es/icon'
import BrandMark from '../components/layout/BrandMark.vue'
import { useAuthStore } from '../stores/auth'
import { safeRedirectPath } from '../utils/redirect'

type AuthMode = 'login' | 'register'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const formRef = ref<FormInstance>()
const activeKey = ref<AuthMode>('login')
const passwordChanged = ref(route.query.password_changed === '1')
const tempPasswordExpiredNotice = computed(
  () => route.query.notice === 'temp-password-expired',
)
const accountDisabledNotice = computed(() => route.query.notice === 'account-disabled')
const form = reactive({
  username: '',
  password: '',
})

const isRegister = computed(() => activeKey.value === 'register')
const submitLabel = computed(() => (isRegister.value ? '注册并登录' : '登录'))

const rules: Record<string, FieldRule[]> = {
  username: [
    { required: true, message: '请输入用户名' },
    { minLength: 3, maxLength: 32, message: '用户名为 3–32 个字符' },
    {
      match: /^[A-Za-z0-9_\u4e00-\u9fff]+$/,
      message: '仅支持字母、数字、下划线、中文',
    },
  ],
  password: [
    { required: true, message: '请输入密码' },
    { minLength: 8, maxLength: 128, message: '密码至少 8 位' },
  ],
}

function handleTabChange(key: string | number): void {
  activeKey.value = key === 'register' ? 'register' : 'login'
  passwordChanged.value = false
  auth.clearError()
  formRef.value?.clearValidate()
}

async function handleSubmit(): Promise<void> {
  if (!formRef.value || auth.loading) return

  const validationErrors = await formRef.value.validate()
  if (validationErrors) return

  try {
    const payload = {
      username: form.username.trim(),
      password: form.password,
    }

    if (isRegister.value) await auth.register(payload)
    else await auth.login(payload)

    await router.replace(safeRedirectPath(route.query.redirect))
  } catch {
    // The auth store normalizes the error; the inline error panel renders auth.error.
  }
}
</script>

<template>
  <main class="login-view">
    <section class="login-view__card" aria-labelledby="login-title">
      <div class="login-view__brand">
        <BrandMark />
        <span class="login-view__name">Bababoi</span>
        <span class="login-view__brand-dot" aria-hidden="true">·</span>
        <span class="login-view__tagline">错题学习机</span>
      </div>

      <header class="login-view__head">
        <p class="kicker">Account</p>
        <Transition name="auth-copy" mode="out-in">
          <div :key="activeKey" class="login-view__head-copy">
            <h1 id="login-title" class="login-view__title">
              {{ isRegister ? '注册学习账号' : '登录学习账号' }}
            </h1>
            <p class="login-view__description">
              {{
                isRegister
                  ? '创建账号后自动登录，错题、任务与练习记录会同步到你的账号。'
                  : '登录后同步你的错题、任务与练习记录。'
              }}
            </p>
          </div>
        </Transition>
      </header>

      <Transition name="notice-pop">
        <div v-if="passwordChanged" class="login-view__notice" role="status">
          <span class="login-view__notice-mark" aria-hidden="true"></span>
          <span>密码已更新，请用新密码重新登录。</span>
        </div>
      </Transition>

      <Transition name="notice-pop">
        <div
          v-if="tempPasswordExpiredNotice && !isRegister"
          class="login-view__notice login-view__notice--danger"
          role="alert"
        >
          <span class="login-view__notice-mark" aria-hidden="true"></span>
          <span>
            临时密码已过期，请
            <RouterLink class="login-view__inline-link" to="/forgot-password">重新提交申请</RouterLink>
            。
          </span>
        </div>
      </Transition>

      <Transition name="notice-pop">
        <div
          v-if="accountDisabledNotice && !isRegister"
          class="login-view__notice login-view__notice--danger"
          role="alert"
        >
          <span class="login-view__notice-mark" aria-hidden="true"></span>
          <span>账号已被禁用，请联系项目管理员处理。</span>
        </div>
      </Transition>

      <div class="login-view__switch" role="group" aria-label="登录或注册">
        <button
          type="button"
          class="login-view__switch-btn"
          :class="{ 'is-active': activeKey === 'login' }"
          :aria-pressed="activeKey === 'login'"
          @click="handleTabChange('login')"
        >
          登录
        </button>
        <button
          type="button"
          class="login-view__switch-btn"
          :class="{ 'is-active': activeKey === 'register' }"
          :aria-pressed="activeKey === 'register'"
          @click="handleTabChange('register')"
        >
          注册
        </button>
      </div>

      <a-form
        ref="formRef"
        class="login-view__form"
        :model="form"
        :rules="rules"
        layout="vertical"
        @submit="handleSubmit"
      >
        <a-form-item field="username" label="用户名">
          <a-input
            v-model="form.username"
            placeholder="3–32 位，字母/数字/下划线/中文"
            :max-length="32"
            autocomplete="username"
            allow-clear
            @input="auth.clearError"
          >
            <template #prefix>
              <IconUser />
            </template>
          </a-input>
        </a-form-item>
        <p v-if="isRegister" class="login-view__field-hint">
          用户名不区分大小写，注册后按原样显示。
        </p>

        <a-form-item field="password" label="密码">
          <a-input-password
            v-model="form.password"
            placeholder="至少 8 位"
            :max-length="128"
            :autocomplete="isRegister ? 'new-password' : 'current-password'"
            allow-clear
            @input="auth.clearError"
          >
            <template #prefix>
              <IconLock />
            </template>
          </a-input-password>
        </a-form-item>

        <div v-if="!isRegister" class="login-view__forgot">
          <RouterLink class="login-view__forgot-link" to="/forgot-password">
            忘记密码？
          </RouterLink>
        </div>

        <Transition name="notice-pop">
          <div v-if="auth.error" class="login-view__error" role="alert">
            <span class="login-view__error-mark" aria-hidden="true"></span>
            <span>
              {{ auth.error }}
              <template v-if="auth.errorCode === 'TEMP_PASSWORD_EXPIRED'">
                <RouterLink class="login-view__inline-link" to="/forgot-password">
                  重新提交密码申请
                </RouterLink>
              </template>
            </span>
          </div>
        </Transition>

        <button
          class="btn btn--primary btn--block login-view__submit"
          type="submit"
          :disabled="auth.loading"
          :aria-busy="auth.loading"
        >
          <span v-if="auth.loading" class="login-view__spinner" aria-hidden="true"></span>
          {{ auth.loading ? '处理中…' : submitLabel }}
        </button>
      </a-form>

      <div class="login-view__hint" role="note">
        <span class="login-view__hint-label">演示账号</span>
        <code class="login-view__hint-code">student01</code>
        <span class="login-view__hint-label">口令见演示手册</span>
      </div>

      <p class="login-view__footnote">演示环境 · 注册后自动登录</p>
    </section>
  </main>
</template>

<style scoped>
.login-view {
  display: grid;
  min-height: 100vh;
  place-items: center;
  padding: var(--space-6) var(--space-4);
  background: var(--color-bg);
}

.login-view__card {
  width: 100%;
  max-width: var(--layout-auth-card-max);
  padding: var(--space-7);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-frame);
  background: var(--color-surface);
  box-shadow: var(--shadow-frame);
  animation: calm-rise-in 0.45s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.login-view__brand {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.login-view__name {
  color: var(--color-text-1);
  font-size: var(--text-lg);
  line-height: var(--text-lg-leading);
  font-weight: 650;
  letter-spacing: -0.01em;
}

.login-view__brand-dot {
  color: var(--color-border-strong);
}

.login-view__tagline {
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.login-view__head {
  margin-top: var(--space-6);
}

.login-view__head-copy {
  min-width: 0;
}

.auth-copy-enter-active,
.auth-copy-leave-active {
  transition:
    opacity 0.16s ease,
    transform 0.16s ease;
}

.auth-copy-enter-from,
.auth-copy-leave-to {
  opacity: 0;
  transform: translateY(4px);
}

.notice-pop-enter-active,
.notice-pop-leave-active,
.notice-slide-enter-active,
.notice-slide-leave-active {
  transition:
    opacity 0.18s ease,
    transform 0.18s ease;
}

.notice-pop-enter-from,
.notice-pop-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

.notice-slide-enter-from,
.notice-slide-leave-to {
  opacity: 0;
  transform: translateY(-3px);
}

.login-view__title {
  margin-top: 6px;
  font-size: var(--text-xl);
  line-height: var(--text-xl-leading);
  font-weight: 650;
  letter-spacing: -0.012em;
}

.login-view__description {
  margin-top: var(--space-2);
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  text-wrap: pretty;
}

.login-view__notice {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  margin-top: var(--space-4);
  padding: 10px var(--space-3);
  border: 1px solid var(--color-success-border);
  border-radius: var(--radius-md);
  background: var(--color-success-soft);
  color: var(--color-success-text);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.login-view__notice-mark {
  flex: none;
  width: 6px;
  height: 6px;
  margin-top: 8px;
  background: currentColor;
}

.login-view__notice--danger {
  border-color: var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}

.login-view__inline-link {
  color: inherit;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 3px;
  white-space: nowrap;
}

.login-view__forgot {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--space-2);
  margin-top: calc(-1 * var(--space-2));
  margin-bottom: var(--space-3);
}

.login-view__forgot-link {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-primary);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.login-view__forgot-link:hover {
  color: var(--color-primary-hover);
}

.login-view__field-hint {
  margin: calc(var(--space-2) * -1) 0 var(--space-3);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.login-view__switch {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  margin-top: var(--space-5);
  padding: 3px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg);
}

.login-view__switch-btn {
  min-height: 34px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-3);
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease,
    color 0.15s ease;
}

.login-view__switch-btn:hover {
  color: var(--color-text-1);
}

.login-view__switch-btn.is-active {
  border-color: var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text-1);
}

.login-view__form {
  margin-top: var(--space-5);
}

.login-view__form :deep(.arco-form-item) {
  margin-bottom: var(--space-4);
}

.login-view__error {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  margin-bottom: var(--space-4);
  padding: 10px var(--space-3);
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-md);
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.login-view__error-mark {
  flex: none;
  width: 6px;
  height: 6px;
  margin-top: 8px;
  background: var(--color-danger);
}

.login-view__submit {
  margin-top: var(--space-1);
}

.login-view__spinner {
  width: 14px;
  height: 14px;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: login-spin 0.7s linear infinite;
}

@keyframes login-spin {
  to {
    transform: rotate(360deg);
  }
}

.login-view__hint {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-5);
  padding: 10px var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}

.login-view__hint-label {
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.login-view__hint-code {
  color: var(--color-text-2);
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.login-view__footnote {
  margin-top: var(--space-4);
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  text-align: center;
}

@media (max-width: 767px) {
  .login-view {
    padding: var(--space-4) var(--space-3);
  }

  .login-view__card {
    padding: var(--space-5);
  }

  .login-view__head {
    margin-top: var(--space-5);
  }

  .login-view__form {
    margin-top: var(--space-4);
  }
}
</style>
