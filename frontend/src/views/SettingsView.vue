<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { IconEye, IconEyeInvisible, IconLock, IconPoweroff } from '@arco-design/web-vue/es/icon'
import HomeMascot from '../components/home/HomeMascot.vue'
import ChangePasswordCard from '../components/settings/ChangePasswordCard.vue'
import {
  deleteAiSettings,
  getAiSettings,
  getPreferences,
  saveAiSettings,
  savePreferences,
} from '../api/settings'
import { normalizeApiError } from '../api/errors'
import { useAuthStore } from '../stores/auth'
import type { AiProvider, AiSettings } from '../api/types'
import {
  DEFAULT_AI_MODEL,
  emptyAiSettingsErrors,
  formatSettingsTime,
  hasAiSettingsErrors,
  toAiSettingsUpdate,
  validateAiSettingsInput,
} from '../utils/settings'
import type { AiSettingsField } from '../utils/settings'

const FIELD_IDS: Record<AiSettingsField, string> = {
  provider: 'settings-provider',
  model: 'settings-model',
  base_url: 'settings-base-url',
  api_key: 'settings-api-key',
}

const FIELD_ORDER: AiSettingsField[] = ['provider', 'model', 'base_url', 'api_key']

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const settings = ref<AiSettings | null>(null)
const loading = ref(true)
const loadError = ref('')
const loadErrorCode = ref('')
const byokUnavailable = ref(false)
const saving = ref(false)
const deleting = ref(false)
const showKey = ref(false)
const confirmDelete = ref(false)
const feedback = ref<{ tone: 'success' | 'danger'; text: string } | null>(null)
const enforceSameType = ref(true)
const preferenceLoading = ref(true)
const preferenceSaving = ref(false)
const preferenceError = ref('')
const preferenceFeedback = ref('')
const preferenceUpdatedAt = ref<string | null>(null)
const preferenceUnavailable = ref(false)
const errors = reactive(emptyAiSettingsErrors())
const form = reactive<{
  provider: AiProvider
  baseUrl: string
  model: string
  apiKey: string
}>({
  provider: 'deepseek',
  baseUrl: '',
  model: DEFAULT_AI_MODEL,
  apiKey: '',
})

const deleteCancelRef = ref<HTMLButtonElement | null>(null)
const deleteTriggerRef = ref<HTMLButtonElement | null>(null)

const user = computed(() => auth.user)
const username = computed(() => user.value?.username ?? '—')
const userInitial = computed(() => Array.from(username.value.trim())[0]?.toUpperCase() ?? '·')
const accountRole = computed(() => (user.value ? '学习账号' : '—'))
const accountStatus = computed(() => (auth.isAuthenticated ? '已登录' : '未登录'))
const accountEmail = computed(() => user.value?.email || '未填写')
const accountCreatedText = computed(() => formatSettingsTime(user.value?.created_at ?? null))
const configured = computed(() => settings.value?.configured === true)
const forcePasswordChange = computed(() => auth.mustChangePassword)
const canReuseKey = computed(
  () => configured.value && form.provider === (settings.value?.provider ?? form.provider),
)
const maskedKey = computed(() => settings.value?.api_key_masked ?? '')
const updatedText = computed(() => formatSettingsTime(settings.value?.updated_at ?? null))
const preferenceUpdatedText = computed(() => formatSettingsTime(preferenceUpdatedAt.value))

const keyStateLabel = computed(() => {
  if (forcePasswordChange.value) return '改密后可用'
  if (loading.value) return '读取中'
  if (loadError.value) return '读取失败'
  if (byokUnavailable.value) return '未启用'
  return configured.value ? '已配置' : '系统默认'
})

const preferenceStateLabel = computed(() => {
  if (forcePasswordChange.value) return '改密后可用'
  if (preferenceLoading.value) return '读取中'
  if (preferenceError.value) return '读取失败'
  if (preferenceUnavailable.value) return '未启用'
  return enforceSameType.value ? '锁定题型' : '允许换题型'
})

const aiStatusTitle = computed(() => {
  if (loading.value) return '正在读取 AI 设置'
  if (loadError.value) return '设置读取失败'
  if (byokUnavailable.value) return '个人 Key 暂未开放'
  return configured.value ? '个人 Key 已配置' : '使用系统默认 Key'
})

const aiStatusMeta = computed(() => {
  if (loading.value) return '正在读取当前设置…'
  if (loadError.value) return loadError.value
  if (byokUnavailable.value) return '当前使用系统默认 Key，后端更新后可在此配置个人 Key。'

  const current = settings.value
  if (!current?.configured) return '未配置个人 Key 时，由后端使用系统默认 Key。'

  const parts = [providerLabel(current.provider), current.model]
  if (current.base_url) parts.push(current.base_url)
  if (updatedText.value) parts.push(`更新于 ${updatedText.value}`)
  return parts.join(' · ')
})

const aiSideMeta = computed(() => {
  if (loading.value) return '正在读取当前设置…'
  if (loadError.value) return '设置读取失败'
  if (byokUnavailable.value) return '当前后端暂未开放'

  const current = settings.value
  if (!current?.configured) return '未配置 · 由后端使用系统默认 Key'
  return [providerLabel(current.provider), current.model].join(' · ')
})

const aiStatusBadge = computed(() => {
  if (loading.value || loadError.value || byokUnavailable.value) return ''
  return configured.value ? '个人 Key' : '系统默认'
})

const aiStatusClass = computed(() => ({
  'ai-status--configured':
    !loading.value && !loadError.value && !byokUnavailable.value && configured.value,
  'ai-status--error': Boolean(loadError.value) || byokUnavailable.value,
  'ai-status--loading': loading.value,
}))

function providerLabel(provider: AiProvider): string {
  return provider === 'openai_compatible' ? 'OpenAI 兼容' : 'DeepSeek'
}

function unconfiguredSettings(): AiSettings {
  return {
    configured: false,
    provider: 'deepseek',
    base_url: null,
    model: DEFAULT_AI_MODEL,
    api_key_masked: null,
    updated_at: null,
  }
}

function applySettings(next: AiSettings): void {
  settings.value = next
  form.provider = next.provider
  form.baseUrl = next.base_url ?? ''
  form.model = next.model || DEFAULT_AI_MODEL
  form.apiKey = ''
  showKey.value = false
  confirmDelete.value = false
  Object.assign(errors, emptyAiSettingsErrors())
}

function clearFieldError(field: AiSettingsField): void {
  errors[field] = ''
}

function handleProviderChange(): void {
  clearFieldError('provider')
  if (form.provider === 'deepseek') clearFieldError('base_url')
}

function clearFormErrors(): void {
  Object.assign(errors, emptyAiSettingsErrors())
}

function focusFirstError(): void {
  const field = FIELD_ORDER.find((item) => errors[item])
  if (!field) return
  document.getElementById(FIELD_IDS[field])?.focus()
}

function errorText(cause: unknown): string {
  const apiError = normalizeApiError(cause)
  return apiError.code ? `${apiError.message}（${apiError.code}）` : apiError.message
}

async function loadSettings(): Promise<void> {
  loading.value = true
  loadError.value = ''
  loadErrorCode.value = ''
  byokUnavailable.value = false
  feedback.value = null

  try {
    applySettings(await getAiSettings())
  } catch (cause) {
    const apiError = normalizeApiError(cause)
    settings.value = null
    if (apiError.status === 404) {
      byokUnavailable.value = true
    } else {
      loadError.value = apiError.message
      loadErrorCode.value = apiError.code
    }
  } finally {
    loading.value = false
  }
}

function retryLoad(): void {
  if (loading.value) return
  void loadSettings()
}

async function loadPreferences(): Promise<void> {
  preferenceLoading.value = true
  preferenceError.value = ''
  preferenceFeedback.value = ''
  preferenceUnavailable.value = false

  try {
    const preferences = await getPreferences()
    enforceSameType.value = preferences.enforce_same_question_type
    preferenceUpdatedAt.value = preferences.updated_at
  } catch (cause) {
    const apiError = normalizeApiError(cause)
    if (apiError.status === 404) {
      preferenceUnavailable.value = true
    } else {
      preferenceError.value = errorText(cause)
    }
  } finally {
    preferenceLoading.value = false
  }
}

function retryPreferences(): void {
  if (preferenceLoading.value) return
  void loadPreferences()
}

async function handlePreferenceChange(value: unknown): Promise<void> {
  const next = value === true
  if (preferenceUnavailable.value || preferenceSaving.value || next === enforceSameType.value)
    return

  const previous = enforceSameType.value
  enforceSameType.value = next
  preferenceSaving.value = true
  preferenceError.value = ''
  preferenceFeedback.value = ''

  try {
    const saved = await savePreferences({ enforce_same_question_type: next })
    enforceSameType.value = saved.enforce_same_question_type
    preferenceUpdatedAt.value = saved.updated_at
    preferenceFeedback.value = saved.enforce_same_question_type
      ? '已开启：生成题必须与原题同题型。'
      : '已关闭：允许生成题换题型。'
  } catch (cause) {
    enforceSameType.value = previous
    preferenceError.value = errorText(cause)
  } finally {
    preferenceSaving.value = false
  }
}

function handlePreferenceToggle(): void {
  void handlePreferenceChange(!enforceSameType.value)
}

async function handleSave(): Promise<void> {
  if (saving.value || deleting.value || loading.value || loadError.value) return

  feedback.value = null
  clearFormErrors()

  const input = {
    provider: form.provider,
    base_url: form.baseUrl,
    model: form.model,
    api_key: form.apiKey,
  }
  Object.assign(
    errors,
    validateAiSettingsInput(input, { apiKeyConfigured: canReuseKey.value }),
  )

  if (hasAiSettingsErrors(errors)) {
    await nextTick()
    focusFirstError()
    return
  }

  saving.value = true

  try {
    const saved = await saveAiSettings(toAiSettingsUpdate(input))
    applySettings(saved)
    feedback.value = {
      tone: 'success',
      text: '个人 API Key 已保存；输入框已清空，前端只保留服务端返回的脱敏值。',
    }
  } catch (cause) {
    const apiError = normalizeApiError(cause)
    if (apiError.status === 503) {
      settings.value = null
      byokUnavailable.value = true
      return
    }
    feedback.value = { tone: 'danger', text: errorText(cause) }
  } finally {
    saving.value = false
  }
}

function requestDelete(): void {
  if (!configured.value || saving.value || deleting.value) return

  feedback.value = null
  confirmDelete.value = true
  void nextTick(() => deleteCancelRef.value?.focus())
}

function cancelDelete(): void {
  if (deleting.value) return

  confirmDelete.value = false
  void nextTick(() => deleteTriggerRef.value?.focus())
}

async function handleDelete(): Promise<void> {
  if (deleting.value) return

  deleting.value = true
  feedback.value = null

  try {
    await deleteAiSettings()
    applySettings(unconfiguredSettings())
    feedback.value = {
      tone: 'success',
      text: '已清除个人 Key；后续 AI 调用将使用系统默认 Key。',
    }
    await nextTick()
    document.getElementById(FIELD_IDS.api_key)?.focus()
  } catch (cause) {
    feedback.value = { tone: 'danger', text: errorText(cause) }
    confirmDelete.value = false
    await nextTick()
    deleteTriggerRef.value?.focus()
  } finally {
    deleting.value = false
  }
}

function handleLogout(): void {
  auth.logout()
  void router.push('/login')
}

function scrollToSecurity(): void {
  document.getElementById('settings-security')?.scrollIntoView({ block: 'start' })
}

onMounted(() => {
  if (forcePasswordChange.value) {
    loading.value = false
    preferenceLoading.value = false
    void nextTick(scrollToSecurity)
    return
  }

  void loadSettings()
  void loadPreferences()

  if (route.query.password === 'change') void nextTick(scrollToSecurity)
})

onBeforeUnmount(() => {
  form.apiKey = ''
  showKey.value = false
})
</script>

<template>
  <div class="settings">
    <header class="settings-hero" aria-labelledby="settings-title">
      <div class="hero__stage">
        <div class="hero__art" aria-hidden="true">
          <HomeMascot :outline-scale="1.03" />
        </div>
      </div>

      <div class="hero__sheet">
        <p class="hero__kicker">
          <span>账户与偏好</span>
          <span class="hero__kicker-sep" aria-hidden="true">·</span>
          <span class="hero__kicker-en">Settings</span>
        </p>
        <h1 id="settings-title">个人设置</h1>

        <p class="hero__summary">
          <span
            ><b>{{ username }}</b> 学习账号</span
          >
          <i class="hero__summary-sep" aria-hidden="true"></i>
          <span class="hero__summary-state">
            <i class="hero__state-dot" aria-hidden="true"></i>
            {{ accountStatus }}
          </span>
          <i class="hero__summary-sep" aria-hidden="true"></i>
          <span
            >生成偏好 <strong>{{ preferenceStateLabel }}</strong></span
          >
          <i class="hero__summary-sep" aria-hidden="true"></i>
          <span
            >个人 Key <strong>{{ keyStateLabel }}</strong></span
          >
        </p>

        <p class="hero__subline">
          账号资料、生成偏好与 AI 接入集中在这里。个人 Key 只提交到服务端，前端不保存完整值。
        </p>

        <div class="hero__actions">
          <a class="btn btn--outline" href="#settings-security">修改密码</a>
          <button class="btn btn--ghost" type="button" @click="handleLogout">
            <IconPoweroff aria-hidden="true" />
            退出登录
          </button>
        </div>
      </div>

      <aside class="hero__side hero__side--left" aria-label="账号摘要">
        <p class="hero__side-label">账号</p>
        <p class="hero__side-identity">
          <span class="hero__monogram" aria-hidden="true">{{ userInitial }}</span>
          <span class="hero__side-identity-main">
            <b>{{ username }}</b>
            <small>#{{ user?.id ?? '—' }} · {{ accountRole }}</small>
          </span>
        </p>
        <p class="hero__side-note">{{ accountEmail }}</p>
        <p v-if="accountCreatedText" class="hero__side-note">注册于 {{ accountCreatedText }}</p>
        <div class="hero__side-rule" aria-hidden="true"></div>
        <p class="hero__side-caption">当前会话已登录 · 修改密码后需要重新登录</p>
        <a class="hero__side-link" href="#settings-account">查看账号资料 →</a>
      </aside>

      <aside v-if="!forcePasswordChange" class="hero__side hero__side--right" aria-label="AI 接入摘要">
        <p class="hero__side-label">AI 接入</p>
        <p class="hero__side-value">
          <b>{{ keyStateLabel }}</b>
        </p>
        <p class="hero__side-note">{{ aiSideMeta }}</p>
        <div class="hero__side-rule" aria-hidden="true"></div>
        <p class="hero__side-caption">生成时由后端使用；清除后立即回到系统默认 Key</p>
        <a class="hero__side-link" href="#settings-ai">管理个人 Key →</a>
      </aside>
    </header>

    <div
      v-if="forcePasswordChange"
      class="settings-alert settings-alert--password"
      role="alert"
    >
      <span class="settings-alert__mark" aria-hidden="true"></span>
      <div class="settings-alert__body">
        <p>当前使用临时密码，需先设置新密码才能继续使用其他功能。</p>
        <a class="btn btn--primary btn--sm" href="#settings-security">立即修改密码</a>
      </div>
    </div>

    <nav class="settings-toc" aria-label="本页导航">
      <span class="settings-toc__label">本页</span>
      <a v-if="!forcePasswordChange" href="#settings-preference"><b>01</b>生成偏好</a>
      <a href="#settings-account"><b>02</b>账号资料</a>
      <a href="#settings-security"><b>03</b>安全</a>
      <a v-if="!forcePasswordChange" href="#settings-ai"><b>04</b>AI 接入</a>
    </nav>

    <section
      v-if="!forcePasswordChange"
      id="settings-preference"
      class="settings-section"
      aria-labelledby="settings-preference-title"
    >
      <header class="section-head">
        <span class="section-head__no" aria-hidden="true">01</span>
        <h2 id="settings-preference-title">生成偏好</h2>
        <span class="section-head__en">Generation</span>
      </header>

      <div class="pref-card">
        <div class="pref-copy">
          <p class="pref-eyebrow">生成规则</p>
          <h3>相似题题型必须与原题一致</h3>
          <p class="pref-desc">
            开启时，生成题必须保持原题题型（选择题 / 填空题 /
            解答题）；不一致会重试一次，仍不一致则生成失败。关闭后允许 AI 根据知识点换题型。
          </p>
          <p v-if="preferenceUpdatedText" class="pref-updated">
            最近更新 <time>{{ preferenceUpdatedText }}</time>
          </p>
        </div>

        <div class="pref-control">
          <div class="pref-control__top">
            <span class="pref-control__label">题型锁定</span>
            <button
              class="switch"
              type="button"
              role="switch"
              :aria-checked="enforceSameType"
              :aria-label="`题型锁定：${preferenceStateLabel}`"
              :disabled="
                preferenceLoading ||
                preferenceSaving ||
                preferenceUnavailable ||
                Boolean(preferenceError)
              "
              @click="handlePreferenceToggle"
            >
              <span class="switch__thumb" aria-hidden="true"></span>
            </button>
          </div>
          <p class="pref-control__state">{{ preferenceStateLabel }}</p>

          <div class="type-rule" aria-hidden="true">
            <span class="type-rule__side">
              <span class="type-rule__caption">原题</span>
              <span class="type-rule__chips">
                <i>选择</i>
                <i>填空</i>
                <i>解答</i>
              </span>
            </span>
            <span class="type-rule__arrow">→</span>
            <span class="type-rule__side">
              <span class="type-rule__caption">生成题</span>
              <span class="type-rule__chips type-rule__chips--result">
                <i>{{ enforceSameType ? '同题型' : '可变题型' }}</i>
              </span>
            </span>
          </div>

          <p v-if="preferenceLoading" class="pref-control__note" role="status">正在读取生成偏好…</p>
          <p v-else-if="preferenceSaving" class="pref-control__note" role="status">
            正在保存生成偏好…
          </p>
          <p v-else-if="preferenceFeedback" class="pref-control__note is-success" role="status">
            {{ preferenceFeedback }}
          </p>
        </div>
      </div>

      <div v-if="preferenceError" class="settings-alert settings-alert--danger" role="alert">
        <span class="settings-alert__mark" aria-hidden="true"></span>
        <div class="settings-alert__body">
          <p>生成偏好读取失败：{{ preferenceError }}</p>
          <button class="btn btn--outline btn--sm" type="button" @click="retryPreferences">
            重试
          </button>
        </div>
      </div>
      <div v-else-if="preferenceUnavailable" class="settings-alert" role="status">
        <span class="settings-alert__mark" aria-hidden="true"></span>
        <div class="settings-alert__body">
          <p>当前后端版本暂未提供生成偏好接口；后端更新后可在此切换。</p>
          <button class="btn btn--outline btn--sm" type="button" @click="retryPreferences">
            重新检测
          </button>
        </div>
      </div>
    </section>

    <div class="settings-split">
      <section
        id="settings-account"
        class="settings-section"
        aria-labelledby="settings-account-title"
      >
        <header class="section-head">
          <span class="section-head__no" aria-hidden="true">02</span>
          <h2 id="settings-account-title">账号资料</h2>
          <span class="section-head__en">Account</span>
        </header>

        <div class="identity">
          <span class="identity__monogram" aria-hidden="true">{{ userInitial }}</span>
          <div class="identity__main">
            <p class="identity__name">{{ username }}</p>
            <p class="identity__meta">#{{ user?.id ?? '—' }} · {{ accountRole }}</p>
          </div>
          <span class="tag tag--ok">
            <span class="dot" aria-hidden="true"></span>
            {{ accountStatus }}
          </span>
        </div>

        <dl class="ledger">
          <div class="ledger__row">
            <dt>用户名</dt>
            <dd>{{ username }}</dd>
          </div>
          <div class="ledger__row">
            <dt>用户 ID</dt>
            <dd class="ledger__mono">#{{ user?.id ?? '—' }}</dd>
          </div>
          <div class="ledger__row">
            <dt>邮箱</dt>
            <dd class="ledger__mono">{{ accountEmail }}</dd>
          </div>
          <div class="ledger__row">
            <dt>账号类型</dt>
            <dd>{{ accountRole }}</dd>
          </div>
          <div v-if="accountCreatedText" class="ledger__row">
            <dt>注册时间</dt>
            <dd class="ledger__mono">{{ accountCreatedText }}</dd>
          </div>
        </dl>

        <p class="section-note">
          账号信息由注册时确定，用户名不可修改；需要重置密码请使用「安全」区块。
        </p>
      </section>

      <section
        id="settings-security"
        class="settings-section"
        aria-labelledby="settings-security-title"
      >
        <header class="section-head">
          <span class="section-head__no" aria-hidden="true">03</span>
          <h2 id="settings-security-title">安全</h2>
          <span class="section-head__en">Security</span>
        </header>

        <ChangePasswordCard :forced="forcePasswordChange" />
      </section>
    </div>

    <section
      v-if="!forcePasswordChange"
      id="settings-ai"
      class="settings-section"
      aria-labelledby="settings-ai-title"
    >
      <header class="section-head">
        <span class="section-head__no" aria-hidden="true">04</span>
        <h2 id="settings-ai-title">AI 接入</h2>
        <span class="section-head__en">BYOK</span>
      </header>

      <div class="ai-panel">
        <div class="ai-status" :class="aiStatusClass">
          <span class="ai-status__dot" aria-hidden="true"></span>
          <div class="ai-status__main">
            <p class="ai-status__title" role="status" aria-live="polite">
              {{ aiStatusTitle }}
            </p>
            <p class="ai-status__meta">{{ aiStatusMeta }}</p>
          </div>
          <span v-if="aiStatusBadge" class="tag" :class="configured ? 'tag--ok' : 'tag--point'">
            {{ aiStatusBadge }}
          </span>
        </div>

        <div v-if="loading" class="ai-skeleton" aria-hidden="true">
          <span class="ai-skeleton__bar ai-skeleton__bar--short"></span>
          <span class="ai-skeleton__bar"></span>
          <span class="ai-skeleton__bar ai-skeleton__bar--medium"></span>
        </div>

        <div v-else-if="loadError" class="settings-alert settings-alert--danger" role="alert">
          <span class="settings-alert__mark" aria-hidden="true"></span>
          <div class="settings-alert__body">
            <p>
              设置读取失败：{{ loadError }}
              <code v-if="loadErrorCode">（{{ loadErrorCode }}）</code>
            </p>
            <button class="btn btn--outline btn--sm" type="button" @click="retryLoad">重试</button>
          </div>
        </div>

        <div v-else-if="byokUnavailable" class="settings-alert" role="status">
          <span class="settings-alert__mark" aria-hidden="true"></span>
          <div class="settings-alert__body">
            <p>个人 Key 功能暂未开放；当前使用系统默认 Key。</p>
            <button class="btn btn--outline btn--sm" type="button" @click="retryLoad">
              重新检测
            </button>
          </div>
        </div>

        <template v-else>
          <div
            v-if="feedback"
            class="settings-alert settings-alert--feedback"
            :class="
              feedback.tone === 'success' ? 'settings-alert--success' : 'settings-alert--danger'
            "
            :role="feedback.tone === 'danger' ? 'alert' : 'status'"
          >
            <span class="settings-alert__mark" aria-hidden="true"></span>
            <span>{{ feedback.text }}</span>
          </div>

          <div class="ai-body">
            <form class="ai-form" novalidate @submit.prevent="handleSave">
              <div class="ai-field">
                <span class="field-label">
                  API 提供方
                  <span class="req-text" aria-hidden="true">*</span>
                </span>
                <div class="provider-options" role="radiogroup" aria-label="API 提供方">
                  <label
                    class="provider-option"
                    :class="{ 'is-selected': form.provider === 'deepseek' }"
                  >
                    <input
                      id="settings-provider"
                      v-model="form.provider"
                      class="provider-option__input sr-only"
                      type="radio"
                      name="settings-provider"
                      value="deepseek"
                      :aria-invalid="errors.provider ? 'true' : 'false'"
                      :aria-describedby="errors.provider ? 'settings-provider-error' : undefined"
                      @change="handleProviderChange"
                    />
                    <span class="provider-option__body">
                      <span class="provider-option__name">DeepSeek</span>
                      <span class="provider-option__desc">官方默认地址，适合直接使用</span>
                    </span>
                    <span class="provider-option__mark" aria-hidden="true"></span>
                  </label>

                  <label
                    class="provider-option"
                    :class="{ 'is-selected': form.provider === 'openai_compatible' }"
                  >
                    <input
                      id="settings-provider-openai"
                      v-model="form.provider"
                      class="provider-option__input sr-only"
                      type="radio"
                      name="settings-provider"
                      value="openai_compatible"
                      :aria-invalid="errors.provider ? 'true' : 'false'"
                      :aria-describedby="errors.provider ? 'settings-provider-error' : undefined"
                      @change="handleProviderChange"
                    />
                    <span class="provider-option__body">
                      <span class="provider-option__name">OpenAI 兼容</span>
                      <span class="provider-option__desc">自定义服务地址与模型</span>
                    </span>
                    <span class="provider-option__mark" aria-hidden="true"></span>
                  </label>
                </div>
                <p v-if="errors.provider" id="settings-provider-error" class="field-error">
                  {{ errors.provider }}
                </p>
              </div>

              <div class="ai-form__row">
                <div class="ai-field">
                  <label class="field-label" for="settings-model">
                    模型
                    <span class="req-text" aria-hidden="true">*</span>
                  </label>
                  <input
                    id="settings-model"
                    v-model="form.model"
                    class="input"
                    type="text"
                    required
                    maxlength="80"
                    autocomplete="off"
                    placeholder="deepseek-flash"
                    :aria-invalid="errors.model ? 'true' : 'false'"
                    :aria-describedby="
                      errors.model
                        ? 'settings-model-hint settings-model-error'
                        : 'settings-model-hint'
                    "
                    @input="clearFieldError('model')"
                  />
                  <p id="settings-model-hint" class="hint ai-form__hint">
                    {{
                      form.provider === 'deepseek'
                        ? '默认 deepseek-flash；使用其他服务时请切换到 OpenAI 兼容并填写对方模型名。'
                        : '填写服务方要求的模型名，例如 gpt-4o-mini。'
                    }}
                  </p>
                  <p v-if="errors.model" id="settings-model-error" class="field-error">
                    {{ errors.model }}
                  </p>
                </div>

                <div class="ai-field">
                  <template v-if="form.provider === 'openai_compatible'">
                    <label class="field-label" for="settings-base-url">
                      Base URL
                      <span class="field-label__opt">可选</span>
                    </label>
                    <input
                      id="settings-base-url"
                      v-model="form.baseUrl"
                      class="input"
                      type="url"
                      inputmode="url"
                      autocomplete="off"
                      placeholder="https://api.example.com/v1"
                      :aria-invalid="errors.base_url ? 'true' : 'false'"
                      :aria-describedby="
                        errors.base_url
                          ? 'settings-base-url-hint settings-base-url-error'
                          : 'settings-base-url-hint'
                      "
                      @input="clearFieldError('base_url')"
                    />
                    <p id="settings-base-url-hint" class="hint ai-form__hint">
                      留空使用服务方默认地址；填写时必须是完整的 https:// 地址。
                    </p>
                    <p v-if="errors.base_url" id="settings-base-url-error" class="field-error">
                      {{ errors.base_url }}
                    </p>
                  </template>
                  <template v-else>
                    <span class="field-label">接口地址</span>
                    <div class="ai-endpoint">
                      <code>https://api.deepseek.com</code>
                      <span>官方默认</span>
                    </div>
                    <p class="hint ai-form__hint">DeepSeek 使用官方默认地址，无需填写 Base URL。</p>
                  </template>
                </div>
              </div>

              <div class="ai-field">
                <div class="ai-label-row">
                  <label class="field-label" for="settings-api-key">
                    API Key
                    <span v-if="!canReuseKey" class="req-text" aria-hidden="true">*</span>
                  </label>
                  <span v-if="configured && maskedKey" class="ai-key-chip">
                    已保存 {{ maskedKey }}
                  </span>
                </div>
                <div class="key-field" :class="{ 'key-field--invalid': errors.api_key }">
                  <input
                    id="settings-api-key"
                    v-model="form.apiKey"
                    class="input key-field__input"
                    :type="showKey ? 'text' : 'password'"
                    :required="!canReuseKey"
                    autocomplete="off"
                    autocapitalize="off"
                    spellcheck="false"
                    placeholder="粘贴你的 API Key（至少 8 个字符）"
                    :aria-invalid="errors.api_key ? 'true' : 'false'"
                    :aria-describedby="
                      errors.api_key
                        ? 'settings-api-key-hint settings-api-key-error'
                        : 'settings-api-key-hint'
                    "
                    @input="clearFieldError('api_key')"
                  />
                  <button
                    class="key-field__toggle"
                    type="button"
                    :aria-pressed="showKey"
                    :aria-label="showKey ? '隐藏 API Key' : '显示 API Key'"
                    @click="showKey = !showKey"
                  >
                    <IconEyeInvisible v-if="showKey" aria-hidden="true" />
                    <IconEye v-else aria-hidden="true" />
                  </button>
                </div>
                <p id="settings-api-key-hint" class="hint ai-form__hint">
                  {{
                    canReuseKey
                      ? '已配置个人 Key；只改模型/地址时可留空，留空会保留原 Key。'
                      : configured
                        ? '切换提供方需要重新填写完整 Key。'
                        : '至少 8 个字符；保存成功后输入框立即清空。'
                  }}
                </p>
                <p v-if="errors.api_key" id="settings-api-key-error" class="field-error">
                  {{ errors.api_key }}
                </p>
              </div>

              <div class="ai-actions">
                <button
                  class="btn btn--primary"
                  type="submit"
                  :disabled="saving || deleting"
                  :aria-busy="saving"
                >
                  {{ saving ? '保存中…' : configured ? '更新设置' : '保存个人 Key' }}
                </button>
                <span class="ai-actions__note">保存后输入框会清空，页面只保留脱敏值。</span>
              </div>

              <div v-if="configured && !confirmDelete" class="ai-danger">
                <div class="ai-danger__copy">
                  <p class="ai-danger__title">清除个人 Key</p>
                  <p class="ai-danger__hint">
                    清除后立即改用系统默认 Key，已有错题和生成记录不受影响。
                  </p>
                </div>
                <button
                  ref="deleteTriggerRef"
                  class="btn btn--danger btn--sm"
                  type="button"
                  :disabled="saving || deleting"
                  @click="requestDelete"
                >
                  清除
                </button>
              </div>

              <div
                v-if="confirmDelete"
                class="ai-confirm"
                role="group"
                aria-labelledby="settings-delete-confirm-title"
                @keydown.esc="cancelDelete"
              >
                <p id="settings-delete-confirm-title" class="ai-confirm__text">
                  确认清除个人 Key？清除后将使用系统默认 Key，此操作不可撤销。
                </p>
                <div class="ai-confirm__actions">
                  <button
                    ref="deleteCancelRef"
                    class="btn btn--outline btn--sm"
                    type="button"
                    :disabled="deleting"
                    @click="cancelDelete"
                  >
                    取消
                  </button>
                  <button
                    class="btn btn--danger btn--sm"
                    type="button"
                    :disabled="deleting"
                    :aria-busy="deleting"
                    @click="handleDelete"
                  >
                    {{ deleting ? '清除中…' : '确认清除' }}
                  </button>
                </div>
              </div>
            </form>

            <aside class="ai-aside">
              <p class="ai-aside__label">密钥去向</p>
              <ol class="ai-steps">
                <li>
                  <span>01</span>
                  <div>
                    <b>只提交到服务端</b>
                    <small>浏览器不保存完整 Key，也不会随请求回显。</small>
                  </div>
                </li>
                <li>
                  <span>02</span>
                  <div>
                    <b>服务端加密保存</b>
                    <small>页面只显示脱敏结果，用于确认当前配置。</small>
                  </div>
                </li>
                <li>
                  <span>03</span>
                  <div>
                    <b>生成时由后端调用</b>
                    <small>清除个人 Key 后，立即回到系统默认 Key。</small>
                  </div>
                </li>
              </ol>
              <div class="ai-aside__note">
                <IconLock aria-hidden="true" />
                <span>密钥属于敏感信息，请勿在公共设备保存个人 Key。</span>
              </div>
            </aside>
          </div>
        </template>
      </div>
    </section>
  </div>
</template>

<style scoped>
.settings {
  min-width: 0;
}

/* --------------------------------------------------------------------------
   Hero
   -------------------------------------------------------------------------- */
.settings-hero {
  position: relative;
}

.hero__stage {
  position: relative;
  height: 300px;
}

.hero__art {
  --hero-cover: 172px;
  position: absolute;
  top: 14px;
  left: 50%;
  width: 340px;
  height: 340px;
  transform: translateX(-50%);
  -webkit-clip-path: inset(0 0 calc(100% - var(--hero-cover)) 0);
  clip-path: inset(0 0 calc(100% - var(--hero-cover)) 0);
  -webkit-mask-image: linear-gradient(
    to bottom,
    #000 0,
    #000 calc(var(--hero-cover) - 56px),
    transparent var(--hero-cover)
  );
  mask-image: linear-gradient(
    to bottom,
    #000 0,
    #000 calc(var(--hero-cover) - 56px),
    transparent var(--hero-cover)
  );
}

.hero__art :deep(.home-mascot__canvas) {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 340px;
  height: 340px;
  transform: translate(-50%, -50%);
}

.hero__sheet {
  position: relative;
  z-index: 1;
  margin-top: -114px;
  padding-top: 30px;
  text-align: center;
}

.hero__kicker {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  margin: 0 0 6px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.hero__kicker-sep {
  color: var(--color-border-strong);
  font-weight: 400;
}

.hero__kicker-en {
  color: var(--color-text-3);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.hero__sheet h1 {
  margin: 0;
  font-size: 30px;
  line-height: 40px;
  font-weight: 650;
  letter-spacing: -0.012em;
}

.hero__summary {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: center;
  gap: 8px 10px;
  margin: 8px 0 0;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 20px;
}

.hero__summary b {
  margin-right: 2px;
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 14px;
  font-weight: 650;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}

.hero__summary strong {
  color: var(--color-text-1);
  font-weight: 650;
}

.hero__summary-sep {
  width: 1px;
  height: 12px;
  align-self: center;
  background: var(--color-border-strong);
}

.hero__summary-state {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.hero__state-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--color-success);
}

.hero__subline {
  max-width: 52em;
  margin: 6px auto 0;
  color: var(--color-text-2);
  font-size: 13px;
  line-height: 21px;
  text-wrap: pretty;
}

.hero__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 16px;
}

.hero__side {
  position: absolute;
  top: 34px;
  bottom: 24px;
  z-index: 2;
  display: flex;
  flex-direction: column;
  width: 240px;
  padding-top: 12px;
  border-top: 1px solid var(--color-border-strong);
  pointer-events: none;
}

.hero__side--left {
  left: 0;
  align-items: flex-start;
  text-align: left;
}

.hero__side--right {
  right: 0;
  align-items: flex-end;
  text-align: right;
}

.hero__side-label {
  margin: 0;
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.hero__side-identity {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 8px 0 0;
}

.hero__monogram {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  flex: none;
  border-radius: 50%;
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  font-size: 17px;
  font-weight: 650;
  line-height: 1;
}

.hero__side-identity-main {
  min-width: 0;
}

.hero__side-identity-main b {
  display: block;
  color: var(--color-text-1);
  font-size: 14px;
  line-height: 20px;
  font-weight: 650;
  overflow-wrap: anywhere;
}

.hero__side-identity-main small {
  display: block;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 15px;
}

.hero__side-value {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: 6px 0 0;
  color: var(--color-text-1);
  font-size: 12px;
  line-height: 1.2;
}

.hero__side-value b {
  font-family: var(--font-sans);
  font-size: 18px;
  font-weight: 650;
  letter-spacing: 0;
  overflow-wrap: anywhere;
}

.hero__side-note {
  margin: 6px 0 0;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
}

.hero__side-rule {
  width: 100%;
  height: 1px;
  margin-top: auto;
  background: var(--color-border);
}

.hero__side-caption {
  margin: 8px 0 0;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
  text-wrap: pretty;
}

.hero__side-link {
  margin-top: 6px;
  color: var(--color-primary);
  font-size: 12px;
  font-weight: 600;
  pointer-events: auto;
}

.hero__side-link:hover {
  color: var(--color-primary-hover);
}

/* --------------------------------------------------------------------------
   Page index
   -------------------------------------------------------------------------- */
.settings-toc {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 18px;
  margin-top: 20px;
  padding: 11px 0;
  border-top: 1px solid var(--color-border);
  border-bottom: 1px solid var(--color-border);
}

.settings-toc__label {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.settings-toc a {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  margin: -3px -6px;
  padding: 3px 6px;
  border-radius: var(--radius-sm);
  color: var(--color-text-2);
  font-size: 13px;
  line-height: 20px;
  transition:
    background-color 0.16s ease,
    color 0.16s ease;
}

.settings-toc a b {
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.settings-toc a:hover {
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
}

/* --------------------------------------------------------------------------
   Sections
   -------------------------------------------------------------------------- */
.settings-section {
  scroll-margin-top: 24px;
  margin-top: var(--space-8);
}

.section-head {
  position: relative;
  display: flex;
  align-items: baseline;
  gap: 14px;
  margin-bottom: 16px;
  padding: 0 0 10px 13px;
  border-bottom: 1px solid var(--color-border);
}

.section-head::before {
  content: '';
  position: absolute;
  top: 15px;
  left: 0;
  width: 3px;
  height: 24px;
  border-radius: 2px;
  background: var(--color-primary);
  transform: translateY(-50%);
}

.section-head__no {
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.section-head h2 {
  margin: 0;
  font-size: 22px;
  line-height: 30px;
  font-weight: 650;
  letter-spacing: -0.01em;
}

.section-head__en {
  margin-left: auto;
  align-self: center;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

/* --------------------------------------------------------------------------
   Generation preference
   -------------------------------------------------------------------------- */
.pref-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: 36px;
  padding: 20px 24px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface-subtle);
}

.pref-eyebrow {
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.pref-copy h3 {
  margin: 6px 0 8px;
  font-size: 18px;
  line-height: 28px;
  font-weight: 650;
  letter-spacing: -0.01em;
}

.pref-desc {
  max-width: 58ch;
  color: var(--color-text-2);
  font-size: 14px;
  line-height: 22px;
  text-wrap: pretty;
}

.pref-updated {
  margin-top: 12px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.pref-updated time {
  font-family: var(--font-mono);
}

.pref-control {
  display: flex;
  flex-direction: column;
  padding-left: 26px;
  border-left: 1px solid var(--color-border);
}

.pref-control__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.pref-control__label {
  color: var(--color-text-1);
  font-size: 13px;
  line-height: 20px;
  font-weight: 600;
}

.pref-control__state {
  margin-top: 4px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.switch {
  position: relative;
  width: 44px;
  height: 24px;
  flex: none;
  padding: 0;
  border: 1px solid var(--color-border-strong);
  border-radius: 999px;
  background: var(--color-bg);
  transition:
    background-color 0.18s ease,
    border-color 0.18s ease;
}

.switch[aria-checked='true'] {
  border-color: var(--color-primary);
  background: var(--color-primary);
}

.switch__thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--color-surface);
  box-shadow: 0 1px 2px rgba(20, 28, 45, 0.18);
  transition: transform 0.26s cubic-bezier(0.34, 1.56, 0.64, 1);
}

.switch[aria-checked='true'] .switch__thumb {
  transform: translateX(20px);
}

.switch:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.type-rule {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px dashed var(--color-border-strong);
}

.type-rule__side {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.type-rule__caption {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.type-rule__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.type-rule__chips i {
  padding: 0 5px;
  border: 1px solid var(--color-border);
  border-radius: 3px;
  background: var(--color-surface);
  color: var(--color-text-2);
  font-size: 10px;
  font-style: normal;
  line-height: 20px;
  white-space: nowrap;
}

.type-rule__chips--result i {
  border-color: var(--color-primary-border);
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  font-weight: 600;
}

.type-rule__arrow {
  margin-top: 15px;
  color: var(--color-border-strong);
  font-size: 12px;
  line-height: 20px;
}

.pref-control__note {
  margin-top: 12px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.pref-control__note.is-success {
  color: var(--color-success-text);
}

/* --------------------------------------------------------------------------
   Shared alerts
   -------------------------------------------------------------------------- */
.settings-alert {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
  color: var(--color-text-2);
  font-size: 13px;
  line-height: 21px;
  animation: calm-pop-in 0.22s ease both;
}

.settings-alert--danger {
  border-color: var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}

.settings-alert--success {
  border-color: var(--color-success-border);
  background: var(--color-success-soft);
  color: var(--color-success-text);
}

.settings-alert--password {
  margin-top: 16px;
  border-color: var(--color-warning-border);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.settings-alert__mark {
  width: 6px;
  height: 6px;
  flex: none;
  margin-top: 8px;
  background: currentColor;
}

.settings-alert__body {
  display: grid;
  justify-items: start;
  gap: 8px;
  min-width: 0;
}

.settings-alert--feedback {
  margin: 16px 24px 0;
}

/* --------------------------------------------------------------------------
   Account + security
   -------------------------------------------------------------------------- */
.settings-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 0;
}

.settings-split .settings-section {
  margin-top: var(--space-8);
}

.settings-split .settings-section:first-child {
  padding-right: 40px;
}

.settings-split .settings-section + .settings-section {
  padding-left: 40px;
  border-left: 1px solid var(--color-border);
}

.identity {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface-subtle);
}

.identity__monogram {
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  flex: none;
  border-radius: 50%;
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  font-size: 19px;
  font-weight: 650;
  line-height: 1;
}

.identity__main {
  min-width: 0;
}

.identity__name {
  color: var(--color-text-1);
  font-size: 18px;
  line-height: 26px;
  font-weight: 650;
  letter-spacing: -0.01em;
  overflow-wrap: anywhere;
}

.identity__meta {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 17px;
  overflow-wrap: anywhere;
}

.identity .tag {
  flex: none;
  margin-left: auto;
}

.ledger {
  margin-top: 18px;
}

.ledger__row {
  display: grid;
  grid-template-columns: 86px minmax(0, 1fr);
  align-items: baseline;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--color-border);
}

.ledger__row:first-child {
  border-top: 1px solid var(--color-border);
}

.ledger__row dt {
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 20px;
}

.ledger__row dd {
  min-width: 0;
  margin: 0;
  color: var(--color-text-1);
  font-size: 13px;
  line-height: 20px;
  overflow-wrap: anywhere;
}

.ledger__mono {
  font-family: var(--font-mono);
  font-size: 12px;
}

.section-note {
  margin-top: 14px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 19px;
  text-wrap: pretty;
}

/* --------------------------------------------------------------------------
   AI / BYOK
   -------------------------------------------------------------------------- */
.ai-panel {
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}

.ai-status {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 15px 20px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
}

.ai-status--configured {
  border-bottom-color: var(--color-success-border);
  background: var(--color-success-soft);
}

.ai-status--error {
  border-bottom-color: var(--color-danger-border);
  background: var(--color-danger-soft);
}

.ai-status--loading {
  border-bottom-color: var(--color-primary-border);
  background: var(--color-primary-softer);
}

.ai-status__dot {
  width: 8px;
  height: 8px;
  flex: none;
  margin-top: 7px;
  border-radius: 50%;
  background: var(--color-text-3);
}

.ai-status--configured .ai-status__dot {
  background: var(--color-success);
}

.ai-status--error .ai-status__dot {
  background: var(--color-danger);
}

.ai-status--loading .ai-status__dot {
  background: var(--color-primary);
  animation: settings-pulse 1.4s ease-in-out infinite;
}

.ai-status__main {
  min-width: 0;
}

.ai-status__title {
  color: var(--color-text-1);
  font-size: 14px;
  line-height: 22px;
  font-weight: 600;
}

.ai-status--error .ai-status__title {
  color: var(--color-danger-text);
}

.ai-status__meta {
  margin-top: 2px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 19px;
  overflow-wrap: anywhere;
}

.ai-status .tag {
  flex: none;
  margin-left: auto;
}

.ai-skeleton {
  display: grid;
  gap: 12px;
  padding: 24px;
}

.ai-skeleton__bar {
  display: block;
  width: 100%;
  height: 42px;
  border-radius: var(--radius-md);
  background: linear-gradient(
    90deg,
    var(--color-surface-subtle) 25%,
    var(--color-bg) 37%,
    var(--color-surface-subtle) 63%
  );
  background-size: 400% 100%;
  animation: settings-shimmer 1.3s ease infinite;
}

.ai-skeleton__bar--short {
  width: 180px;
  height: 14px;
}

.ai-skeleton__bar--medium {
  width: 62%;
  height: 14px;
}

.ai-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: 40px;
  padding: 22px 24px 24px;
}

.ai-form {
  display: grid;
  gap: 18px;
  min-width: 0;
}

.ai-form__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 16px;
}

.ai-field {
  min-width: 0;
}

.ai-form__hint {
  margin-top: 6px;
}

.field-label__opt {
  margin-left: 4px;
  color: var(--color-text-3);
  font-size: 11px;
  font-weight: 400;
}

.provider-options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.provider-option {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 60px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease;
}

.provider-option:hover {
  border-color: var(--color-border-strong);
}

.provider-option.is-selected {
  border-color: var(--color-primary);
  background: var(--color-primary-softer);
  box-shadow: inset 0 0 0 1px var(--color-primary);
}

.provider-option:has(.provider-option__input:focus-visible) {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.provider-option__body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.provider-option__name {
  color: var(--color-text-1);
  font-size: 13px;
  line-height: 20px;
  font-weight: 600;
}

.provider-option__desc {
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 17px;
}

.provider-option__mark {
  position: relative;
  width: 16px;
  height: 16px;
  flex: none;
  margin-left: auto;
  border: 1px solid var(--color-border-strong);
  border-radius: 50%;
  background: var(--color-surface);
  transition:
    border-color 0.16s ease,
    background-color 0.16s ease,
    transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
}

.provider-option.is-selected .provider-option__mark {
  border-color: var(--color-primary);
  background: var(--color-primary);
  transform: scale(1.08);
}

.provider-option.is-selected .provider-option__mark::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-on-primary);
  transform: translate(-50%, -50%);
}

.ai-endpoint {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: var(--control-height);
  padding: 0 12px;
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}

.ai-endpoint code {
  min-width: 0;
  color: var(--color-text-2);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.ai-endpoint span {
  margin-left: auto;
  flex: none;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.06em;
}

.ai-label-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.ai-key-chip {
  flex: none;
  padding: 1px 6px;
  border: 1px solid var(--color-success-border);
  border-radius: 3px;
  background: var(--color-success-soft);
  color: var(--color-success-text);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 18px;
}

.key-field {
  position: relative;
  display: flex;
}

.key-field__input {
  padding-right: 46px;
}

.key-field--invalid .key-field__input {
  border-color: var(--color-danger);
}

.key-field__toggle {
  position: absolute;
  top: 4px;
  right: 4px;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-3);
}

.key-field__toggle:hover {
  background: var(--color-bg);
  color: var(--color-text-1);
}

.key-field__toggle svg {
  width: var(--icon-sm);
  height: var(--icon-sm);
}

.ai-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding-top: 2px;
}

.ai-actions__note {
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.ai-danger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 13px 14px;
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-md);
  background: var(--color-danger-soft);
}

.ai-danger__copy {
  min-width: 0;
}

.ai-danger__title {
  color: var(--color-danger-text);
  font-size: 13px;
  line-height: 20px;
  font-weight: 600;
}

.ai-danger__hint {
  margin-top: 2px;
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 18px;
  text-wrap: pretty;
}

.ai-danger .btn {
  flex: none;
  background: var(--color-surface);
}

.ai-confirm {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
}

.ai-confirm__text {
  color: var(--color-danger-text);
  font-size: 13px;
  line-height: 20px;
}

.ai-confirm__actions {
  display: flex;
  gap: 8px;
}

.ai-aside {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding-left: 28px;
  border-left: 1px solid var(--color-border);
}

.ai-aside__label {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.ai-steps {
  display: grid;
  gap: 14px;
  margin: 16px 0 0;
  padding: 0;
  list-style: none;
}

.ai-steps li {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr);
  gap: 8px;
}

.ai-steps li > span {
  padding-top: 1px;
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.ai-steps b {
  display: block;
  color: var(--color-text-1);
  font-size: 13px;
  line-height: 20px;
  font-weight: 600;
}

.ai-steps small {
  display: block;
  margin-top: 2px;
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 17px;
  text-wrap: pretty;
}

.ai-aside__note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: auto;
  padding-top: 18px;
  border-top: 1px dashed var(--color-border-strong);
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 17px;
}

.ai-aside__note svg {
  width: 15px;
  height: 15px;
  flex: none;
  margin-top: 1px;
  color: var(--color-primary-active);
}

@keyframes settings-pulse {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0.35;
  }
}

@keyframes settings-shimmer {
  0% {
    background-position: 100% 50%;
  }

  100% {
    background-position: 0 50%;
  }
}

/* --------------------------------------------------------------------------
   Responsive
   -------------------------------------------------------------------------- */
@media (max-width: 1024px) {
  .hero__side {
    display: none;
  }
}

@media (max-width: 900px) {
  .settings-split {
    grid-template-columns: minmax(0, 1fr);
  }

  .settings-split .settings-section:first-child {
    padding-right: 0;
  }

  .settings-split .settings-section + .settings-section {
    padding-left: 0;
    border-left: 0;
  }

  .ai-body {
    grid-template-columns: minmax(0, 1fr);
    gap: 24px;
  }

  .ai-aside {
    padding-top: 20px;
    padding-left: 0;
    border-top: 1px solid var(--color-border);
    border-left: 0;
  }

  .ai-aside__note {
    margin-top: 16px;
  }
}

@media (max-width: 767px) {
  .hero__stage {
    height: 240px;
  }

  .hero__art {
    --hero-cover: 150px;
    top: 0;
    width: 300px;
    height: 300px;
  }

  .hero__art :deep(.home-mascot__canvas) {
    width: 300px;
    height: 300px;
  }

  .hero__sheet {
    margin-top: -74px;
    padding-top: 24px;
  }

  .hero__sheet h1 {
    font-size: 26px;
    line-height: 34px;
  }

  .hero__summary {
    gap: 6px 8px;
    font-size: 11px;
  }

  .hero__summary-sep {
    display: none;
  }

  .settings-toc {
    flex-wrap: nowrap;
    gap: 16px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .settings-toc::-webkit-scrollbar {
    display: none;
  }

  .settings-toc a {
    flex: none;
  }

  .section-head h2 {
    font-size: 18px;
    line-height: 26px;
  }

  .section-head::before {
    top: 13px;
    height: 22px;
  }

  .pref-card {
    grid-template-columns: minmax(0, 1fr);
    gap: 22px;
    padding: 18px;
  }

  .pref-control {
    padding-top: 18px;
    padding-left: 0;
    border-top: 1px solid var(--color-border);
    border-left: 0;
  }

  .identity {
    padding: 14px;
  }

  .ledger__row {
    grid-template-columns: 76px minmax(0, 1fr);
  }

  .ai-form__row {
    grid-template-columns: minmax(0, 1fr);
  }

  .provider-options {
    grid-template-columns: minmax(0, 1fr);
  }

  .ai-status {
    flex-wrap: wrap;
    padding: 14px 16px;
  }

  .ai-status .tag {
    margin-left: 0;
  }

  .ai-skeleton {
    padding: 18px;
  }

  .ai-body {
    padding: 18px;
  }

  .settings-alert--feedback {
    margin: 14px 18px 0;
  }

  .ai-actions {
    flex-direction: column;
    align-items: stretch;
  }

  .ai-actions .btn {
    width: 100%;
  }

  .ai-danger {
    flex-direction: column;
    align-items: stretch;
  }

  .ai-danger .btn {
    width: 100%;
  }

  .ai-confirm {
    align-items: stretch;
    flex-direction: column;
  }

  .ai-confirm__actions {
    flex-direction: column;
  }

  .ai-confirm__actions .btn {
    width: 100%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .switch,
  .switch__thumb {
    transition: none;
  }

  .ai-status--loading .ai-status__dot,
  .ai-skeleton__bar {
    animation: none;
  }
}
</style>
