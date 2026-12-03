<script setup lang="ts">
import { nextTick, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import BrandMark from '../components/layout/BrandMark.vue'
import { submitPasswordResetRequest } from '../api/auth'
import { normalizeApiError } from '../api/errors'
import {
  emptyPasswordResetErrors,
  hasPasswordResetErrors,
  validatePasswordResetInput,
} from '../utils/passwordReset'
import type { PasswordResetField } from '../utils/passwordReset'

const FIELD_IDS: Record<PasswordResetField, string> = {
  username: 'reset-username',
  email: 'reset-email',
  reason: 'reset-reason',
}

const FIELD_ORDER: PasswordResetField[] = ['username', 'email', 'reason']

const form = reactive({
  username: '',
  email: '',
  reason: '',
})
const errors = reactive(emptyPasswordResetErrors())
const submitting = ref(false)
const submitted = ref(false)
const errorText = ref('')

function clearField(field: PasswordResetField): void {
  errors[field] = ''
  errorText.value = ''
}

function focusFirstError(): void {
  const field = FIELD_ORDER.find((item) => errors[item])
  if (!field) return
  document.getElementById(FIELD_IDS[field])?.focus()
}

async function handleSubmit(): Promise<void> {
  if (submitting.value) return

  errorText.value = ''
  Object.assign(errors, validatePasswordResetInput(form))

  if (hasPasswordResetErrors(errors)) {
    await nextTick()
    focusFirstError()
    return
  }

  submitting.value = true

  try {
    await submitPasswordResetRequest({
      username: form.username.trim(),
      ...(form.email.trim() ? { email: form.email.trim() } : {}),
      ...(form.reason.trim() ? { reason: form.reason.trim() } : {}),
    })
    submitted.value = true
  } catch (cause) {
    const apiError = normalizeApiError(cause)
    if (apiError.status === 429) {
      errorText.value = '提交过于频繁，请稍后再试。'
    } else if (apiError.status === 0) {
      errorText.value = '网络连接失败，请检查网络后重试。'
    } else {
      errorText.value = apiError.code
        ? `${apiError.message}（${apiError.code}）`
        : apiError.message
    }
  } finally {
    submitting.value = false
  }
}

function resetForm(): void {
  submitted.value = false
  errorText.value = ''
  Object.assign(errors, emptyPasswordResetErrors())
}
</script>

<template>
  <main class="reset-view">
    <section class="reset-card" aria-labelledby="reset-title">
      <div class="reset-brand">
        <BrandMark />
        <span class="reset-brand__name">Bababoi</span>
        <span class="reset-brand__dot" aria-hidden="true">·</span>
        <span class="reset-brand__tagline">错题学习机</span>
      </div>

      <header class="reset-head">
        <p class="kicker">Account recovery</p>
        <h1 id="reset-title">找回密码</h1>
        <p>
          提交申请后由管理员核验身份，并通过约定渠道发放一次性临时密码。当前版本不提供邮箱自助重置。
        </p>
      </header>

      <div v-if="submitted" class="reset-done" role="status">
        <span class="reset-done__mark" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="m5 12.5 4.2 4.2L19 7" />
          </svg>
        </span>
        <div>
          <h2>如果账号存在，申请已提交</h2>
          <p>
            管理员核验后会按申请中填写的方式联系你；收到临时密码后请尽快登录并在设置页修改。
          </p>
        </div>
      </div>

      <form v-else class="reset-form" novalidate @submit.prevent="handleSubmit">
        <div class="field">
          <label class="field-label" for="reset-username">
            用户名
            <span class="req-text" aria-hidden="true">*</span>
          </label>
          <input
            id="reset-username"
            v-model="form.username"
            class="input"
            type="text"
            required
            maxlength="32"
            autocomplete="username"
            placeholder="3–32 位，字母/数字/下划线/中文"
            :aria-invalid="errors.username ? 'true' : 'false'"
            :aria-describedby="errors.username ? 'reset-username-error' : undefined"
            @input="clearField('username')"
          />
          <p v-if="errors.username" id="reset-username-error" class="field-error">
            {{ errors.username }}
          </p>
        </div>

        <div class="field">
          <label class="field-label" for="reset-email">邮箱（选填）</label>
          <input
            id="reset-email"
            v-model="form.email"
            class="input"
            type="email"
            maxlength="128"
            autocomplete="email"
            placeholder="用于管理员核对身份"
            :aria-invalid="errors.email ? 'true' : 'false'"
            :aria-describedby="errors.email ? 'reset-email-error' : undefined"
            @input="clearField('email')"
          />
          <p v-if="errors.email" id="reset-email-error" class="field-error">
            {{ errors.email }}
          </p>
        </div>

        <div class="field">
          <label class="field-label" for="reset-reason">情况说明（选填）</label>
          <textarea
            id="reset-reason"
            v-model="form.reason"
            class="input reset-reason"
            rows="3"
            maxlength="255"
            placeholder="例如：记得注册邮箱、最近一次登录时间，方便管理员核验"
            :aria-invalid="errors.reason ? 'true' : 'false'"
            :aria-describedby="errors.reason ? 'reset-reason-error' : 'reset-reason-hint'"
            @input="clearField('reason')"
          />
          <p v-if="errors.reason" id="reset-reason-error" class="field-error">
            {{ errors.reason }}
          </p>
          <p v-else id="reset-reason-hint" class="hint">
            不会展示账号是否存在，也不会在本页显示临时密码。
          </p>
        </div>

        <div v-if="errorText" class="reset-alert" role="alert">
          <span class="reset-alert__mark" aria-hidden="true"></span>
          <span>{{ errorText }}</span>
        </div>

        <button class="btn btn--primary btn--block" type="submit" :disabled="submitting">
          {{ submitting ? '正在提交…' : '提交申请' }}
        </button>
      </form>

      <div class="reset-actions">
        <RouterLink class="reset-link" to="/login">返回登录</RouterLink>
        <button v-if="submitted" class="reset-link reset-link--button" type="button" @click="resetForm">
          再提交一份
        </button>
      </div>

      <ol class="reset-steps">
        <li><b>01</b><span>提交用户名与可核验信息</span></li>
        <li><b>02</b><span>管理员审批并生成一次性临时密码</span></li>
        <li><b>03</b><span>用临时密码登录，再设置自己的新密码</span></li>
      </ol>
    </section>
  </main>
</template>

<style scoped>
.reset-view {
  display: grid;
  min-height: 100vh;
  place-items: center;
  padding: var(--space-6) var(--space-4);
  background: var(--color-bg);
}

.reset-card {
  width: 100%;
  max-width: 560px;
  padding: var(--space-7);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-frame);
  background: var(--color-surface);
  box-shadow: var(--shadow-frame);
  animation: calm-rise-in 0.4s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.reset-brand {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.reset-brand__name {
  color: var(--color-text-1);
  font-size: var(--text-lg);
  line-height: var(--text-lg-leading);
  font-weight: 650;
  letter-spacing: -0.01em;
}

.reset-brand__dot {
  color: var(--color-border-strong);
}

.reset-brand__tagline {
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.reset-head {
  margin-top: var(--space-6);
}

.reset-head h1 {
  margin-top: 6px;
  font-size: var(--text-xl);
  line-height: var(--text-xl-leading);
  font-weight: 650;
  letter-spacing: -0.012em;
}

.reset-head p:last-child {
  margin-top: var(--space-2);
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  text-wrap: pretty;
}

.reset-form {
  display: grid;
  gap: var(--space-4);
  margin-top: var(--space-5);
}

.reset-reason {
  min-height: 96px;
  padding-top: 10px;
  resize: vertical;
}

.reset-alert {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  padding: 10px var(--space-3);
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-md);
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.reset-alert__mark {
  flex: none;
  width: 6px;
  height: 6px;
  margin-top: 8px;
  background: currentColor;
}

.reset-done {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  margin-top: var(--space-5);
  padding: var(--space-4);
  border: 1px solid var(--color-success-border);
  border-radius: var(--radius-lg);
  background: var(--color-success-soft);
  color: var(--color-success-text);
  animation: calm-pop-in 0.22s ease both;
}

.reset-done__mark {
  display: grid;
  flex: none;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: var(--color-surface);
  color: var(--color-success-text);
}

.reset-done__mark svg {
  width: 17px;
  height: 17px;
}

.reset-done h2 {
  margin: 0;
  font-size: var(--text-base);
  line-height: 1.5;
  font-weight: 650;
}

.reset-done p {
  margin-top: 4px;
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  text-wrap: pretty;
}

.reset-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-5);
}

.reset-link {
  color: var(--color-primary);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  font-weight: 500;
}

.reset-link:hover {
  color: var(--color-primary-hover);
}

.reset-link--button {
  padding: 0;
  border: 0;
  background: transparent;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.reset-steps {
  display: grid;
  gap: 8px;
  margin-top: var(--space-6);
  padding-top: var(--space-5);
  border-top: 1px solid var(--color-border);
  list-style: none;
}

.reset-steps li {
  display: flex;
  align-items: baseline;
  gap: 10px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 20px;
}

.reset-steps b {
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

@media (max-width: 600px) {
  .reset-view {
    padding: var(--space-4) var(--space-3);
  }

  .reset-card {
    padding: var(--space-5);
  }
}
</style>
