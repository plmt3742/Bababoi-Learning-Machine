<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { IconDown, IconPoweroff } from '@arco-design/web-vue/es/icon'
import { useAuthStore } from '../../stores/auth'
import BrandMark from './BrandMark.vue'
import NavTrail from './NavTrail.vue'
import { accountNavigation, topNavigation } from './navigation'
import { navTrail } from '../../composables/useNavTrail'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const activeKey = computed(() => route.meta.navKey)
const pageTitle = computed(() => route.meta.title ?? '错题学习机')
const trailEnabled = computed(() => Boolean(route.meta.navTrail))
const crumbs = computed(() => (trailEnabled.value ? navTrail.value : []))
const activeNavIndex = computed(() =>
  topNavigation.findIndex((item) => item.key === activeKey.value),
)
const leadingNavigation = computed(() =>
  activeNavIndex.value >= 0 ? topNavigation.slice(0, activeNavIndex.value + 1) : [],
)
const trailingNavigation = computed(() =>
  activeNavIndex.value >= 0 ? topNavigation.slice(activeNavIndex.value + 1) : topNavigation,
)
const activeNavLabel = computed(
  () => topNavigation.find((item) => item.key === activeKey.value)?.label ?? '',
)
const mobileLocation = computed(() => {
  if (!trailEnabled.value || crumbs.value.length === 0) return pageTitle.value
  return [activeNavLabel.value, ...crumbs.value.map((crumb) => crumb.label)]
    .filter(Boolean)
    .join(' › ')
})
const displayName = computed(() => auth.user?.username ?? '已登录')
const initial = computed(() => displayName.value.slice(0, 1).toUpperCase())

let navFlipCleanup: (() => void) | null = null

function stopNavFlip(): void {
  navFlipCleanup?.()
  navFlipCleanup = null
}

watch(activeKey, async (next, previous) => {
  if (!previous || next === previous) return
  if (window.matchMedia('(max-width: 767px)').matches) return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

  stopNavFlip()
  const before = new Map<string, number>()
  for (const link of document.querySelectorAll<HTMLElement>('.appbar__nav > a')) {
    const href = link.getAttribute('href')
    if (href) before.set(href, link.getBoundingClientRect().left)
  }

  await nextTick()

  const moved: HTMLElement[] = []
  for (const link of document.querySelectorAll<HTMLElement>('.appbar__nav > a')) {
    const href = link.getAttribute('href')
    if (!href) continue
    const oldX = before.get(href)
    if (oldX === undefined) continue
    const offset = oldX - link.getBoundingClientRect().left
    if (Math.abs(offset) < 16) continue
    link.style.transition = 'none'
    link.style.transform = `translate3d(${offset}px, 0, 0)`
    moved.push(link)
  }

  if (moved.length === 0) return

  void document.body.offsetWidth
  for (const link of moved) {
    link.style.transition = 'transform 0.37s cubic-bezier(0.22, 1, 0.36, 1)'
    link.style.transform = ''
  }

  const timer = window.setTimeout(() => {
    for (const link of moved) {
      link.style.transition = ''
      link.style.transform = ''
    }
    navFlipCleanup = null
  }, 400)

  navFlipCleanup = () => {
    window.clearTimeout(timer)
    for (const link of moved) {
      link.style.transition = ''
      link.style.transform = ''
    }
  }
})

onBeforeUnmount(stopNavFlip)

function handleNavigate(to: string): void {
  void router.push(to)
}

async function handleLogout(): Promise<void> {
  auth.logout()
  await router.push('/login')
}
</script>

<template>
  <header class="appbar">
    <div class="appbar__main">
      <RouterLink class="appbar__brand" to="/" aria-label="Bababoi 首页">
        <BrandMark :size="20" />
        <span class="appbar__word">Bababoi</span>
        <span class="appbar__sep" aria-hidden="true" />
        <small>错题学习机</small>
      </RouterLink>

      <span class="appbar__current" :title="mobileLocation">{{ mobileLocation }}</span>

      <nav class="appbar__nav" aria-label="主要导航">
        <RouterLink
          v-for="item in leadingNavigation"
          :key="item.key"
          :to="item.to"
          :aria-current="activeKey === item.key ? 'page' : undefined"
        >
          {{ item.label }}
        </RouterLink>

        <span v-if="trailEnabled && activeNavIndex >= 0" class="appbar__trail-inline">
          <NavTrail :key="`trail-${activeKey}`" :crumbs="crumbs" variant="inline" />
        </span>

        <RouterLink
          v-for="item in trailingNavigation"
          :key="item.key"
          :to="item.to"
          :aria-current="activeKey === item.key ? 'page' : undefined"
        >
          {{ item.label }}
        </RouterLink>
      </nav>

      <div class="appbar__right">
        <a-dropdown v-if="auth.isAuthenticated" trigger="click" position="br">
          <button class="appbar__user" type="button" aria-label="账号菜单">
            <span class="user__avatar" aria-hidden="true">{{ initial }}</span>
            <span class="user__name">{{ displayName }}</span>
            <IconDown class="user__chevron" aria-hidden="true" />
          </button>
          <template #content>
            <a-doption
              v-for="item in accountNavigation"
              :key="item.key"
              @click="handleNavigate(item.to)"
            >
              <template #icon>
                <component :is="item.icon" />
              </template>
              {{ item.label }}
            </a-doption>
            <a-doption @click="handleLogout">
              <template #icon>
                <IconPoweroff />
              </template>
              退出登录
            </a-doption>
          </template>
        </a-dropdown>

        <RouterLink v-else class="appbar__login" to="/login">登录</RouterLink>
      </div>
    </div>

    <div
      v-if="trailEnabled"
      class="appbar__crumbbar-slot"
      :class="{ 'is-open': crumbs.length > 0 }"
      :aria-hidden="crumbs.length ? undefined : 'true'"
      :inert="crumbs.length === 0"
    >
      <div class="appbar__crumbbar-clip">
        <div class="appbar__crumbbar">
          <span class="appbar__crumbbar-label">当前位置</span>
          <NavTrail :key="`trail-${activeKey}`" :crumbs="crumbs" variant="row" />
        </div>
      </div>
    </div>
  </header>
</template>

<style scoped>
.appbar {
  border-bottom: 1px solid var(--color-border);
  border-radius: var(--radius-frame) var(--radius-frame) 0 0;
  background: var(--color-surface);
}

.appbar__main {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  height: var(--layout-topbar-height);
  padding: 0 var(--space-5);
}

.appbar__brand {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  flex: none;
  color: var(--color-text-1);
  font-size: 15px;
  line-height: 22px;
  transition: opacity 0.16s ease;
}

.appbar__brand:hover {
  color: var(--color-text-1);
  opacity: 0.78;
}

.appbar__word {
  font-weight: 650;
  letter-spacing: 0.005em;
}

.appbar__sep {
  width: 1px;
  height: 15px;
  background: var(--color-border-strong);
}

.appbar__brand small {
  color: var(--color-text-3);
  font-size: var(--text-sm);
  font-weight: 400;
  letter-spacing: 0.01em;
}

.appbar__current {
  display: none;
  min-width: 0;
  overflow: hidden;
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.appbar__nav {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  margin-left: var(--space-2);
}

.appbar__nav > a {
  display: inline-flex;
  flex: none;
  align-items: center;
  min-height: 34px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  white-space: nowrap;
  transition:
    background-color 0.16s ease,
    color 0.16s ease;
}

.appbar__nav > a:hover {
  background: var(--color-bg);
  color: var(--color-text-1);
}

.appbar__nav > a[aria-current='page'] {
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  font-weight: 600;
}

.appbar__trail-inline {
  display: inline-flex;
  flex: 0 1 auto;
  min-width: 0;
}

.appbar__crumbbar-slot {
  display: none;
}

.appbar__crumbbar-clip {
  min-height: 0;
  overflow: hidden;
}

.appbar__crumbbar {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 4px var(--space-5) 7px;
  border-top: 1px solid var(--color-border);
}

.appbar__crumbbar-label {
  flex: none;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.appbar__right {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-left: auto;
}

.appbar__login {
  color: var(--color-primary-active);
  font-size: var(--text-sm);
  font-weight: 500;
  transition: color 0.16s ease;
}

.appbar__login:hover {
  color: var(--color-primary);
}

.appbar__user {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  transition: color 0.16s ease;
}

.appbar__user:hover {
  color: var(--color-text-1);
}

.user__avatar {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  font-size: var(--text-sm);
  font-weight: 650;
  line-height: 1;
  transition: transform 0.18s cubic-bezier(0.34, 1.56, 0.64, 1);
}

.appbar__user:hover .user__avatar {
  transform: scale(1.06);
}

.user__name {
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user__chevron {
  width: 14px;
  height: 14px;
  color: var(--color-text-3);
}

@media (max-width: 1099px) {
  .appbar__trail-inline {
    display: none;
  }

  .appbar__crumbbar-slot {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows 0.3s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .appbar__crumbbar-slot.is-open {
    grid-template-rows: 1fr;
  }
}

@media (max-width: 1023px) {
  .appbar__main {
    gap: var(--space-3);
    padding: 0 var(--space-4);
  }

  .appbar__sep,
  .appbar__brand small {
    display: none;
  }

  .appbar__nav {
    margin-left: 0;
    gap: 0;
  }

  .appbar__nav > a {
    padding: 0 8px;
  }

  .appbar__crumbbar {
    padding-right: var(--space-4);
    padding-left: var(--space-4);
  }

  .user__name {
    max-width: 96px;
  }
}

@media (max-width: 767px) {
  .appbar {
    border-radius: 8px 8px 0 0;
  }

  .appbar__main {
    height: var(--layout-mobile-header-height);
    gap: 10px;
    padding: 0 var(--space-4);
  }

  .appbar__crumbbar-slot {
    display: none;
  }

  .appbar__brand {
    font-size: var(--text-sm);
  }

  .appbar__brand small,
  .appbar__sep,
  .appbar__nav {
    display: none;
  }

  .appbar__current {
    display: block;
    flex: 1 1 auto;
  }

  .user__name,
  .user__chevron {
    display: none;
  }

  .user__avatar {
    width: 26px;
    height: 26px;
    font-size: var(--text-sm);
  }
}
@media (prefers-reduced-motion: reduce) {
  .appbar__crumbbar-slot {
    transition: none;
  }
}
</style>
