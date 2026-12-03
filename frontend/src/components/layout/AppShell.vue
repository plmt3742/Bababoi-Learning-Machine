<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import AppTopBar from './AppTopBar.vue'
import CursorOrb from '../common/CursorOrb.vue'
import { orbStatus } from '../../composables/useOrbStatus'
import { mobileNavigation } from './navigation'

const route = useRoute()
const activeKey = computed(() => route.meta.navKey)
</script>

<template>
  <div class="app-shell">
    <a class="skip-link" href="#main-content">跳到主要内容</a>

    <div class="app-frame">
      <AppTopBar />
      <main
        id="main-content"
        class="app-viewport"
        tabindex="-1"
      >
        <CursorOrb :mode="orbStatus.mode" />
        <RouterView v-slot="{ Component }">
          <Transition name="page-swap" mode="out-in" appear>
            <component :is="Component" :key="route.path" />
          </Transition>
        </RouterView>
      </main>
    </div>

    <nav class="mobile-nav" aria-label="快捷导航">
      <RouterLink
        v-for="item in mobileNavigation"
        :key="item.key"
        :to="item.to"
        :aria-current="activeKey === item.key ? 'page' : undefined"
      >
        <component :is="item.icon" class="mobile-nav__icon" aria-hidden="true" />
        <span>{{ item.label }}</span>
      </RouterLink>
    </nav>
  </div>
</template>

<style scoped>
.app-shell {
  min-height: 100vh;
  padding: var(--space-6) 0 var(--space-8);
  background: var(--color-bg);
}

.skip-link {
  position: fixed;
  top: var(--space-2);
  left: var(--space-2);
  z-index: 200;
  padding: 10px 14px;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-primary-active);
  font-size: var(--text-sm);
  transform: translateY(-160%);
}

.skip-link:focus {
  transform: translateY(0);
}

.app-frame {
  width: calc(100% - 64px);
  max-width: var(--layout-frame-max);
  margin: 0 auto;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-frame);
  background: var(--color-surface);
  box-shadow: var(--shadow-frame);
}

.app-viewport {
  position: relative;
  padding: var(--space-7);
  border-radius: 0 0 var(--radius-frame) var(--radius-frame);
  background: var(--color-surface);
}

.app-viewport > :not(.cursor-orb) {
  position: relative;
  z-index: 1;
}

.app-viewport:focus {
  outline: none;
}

/* Route change: a short breath instead of a hard cut. The entering page rises
   a few pixels while the leaving one fades quickly, so navigation feels light
   without delaying the new content for long. */
.page-swap-enter-active {
  transition:
    opacity 0.24s ease,
    transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
}

.page-swap-leave-active {
  transition:
    opacity 0.12s ease,
    transform 0.12s ease;
}

.page-swap-enter-from {
  opacity: 0;
  transform: translateY(10px);
}

.page-swap-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

@media print {
  .page-swap-enter-active,
  .page-swap-leave-active,
  .page-swap-enter-from,
  .page-swap-leave-to {
    opacity: 1 !important;
    transform: none !important;
    transition: none !important;
  }
}

.mobile-nav {
  display: none;
}

@media (max-width: 767px) {
  .app-shell {
    padding: var(--space-4) 0 calc(var(--layout-bottom-nav-height) + var(--space-5));
  }

  .app-frame {
    width: calc(100% - 32px);
  }

  .app-viewport {
    padding: var(--space-4);
    border-radius: 0 0 8px 8px;
  }

  .mobile-nav {
    position: fixed;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: var(--z-mobile-nav);
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    padding: 5px 8px calc(5px + env(safe-area-inset-bottom));
    border-top: 1px solid var(--color-border-strong);
    background: var(--color-surface);
  }

  .mobile-nav a {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-height: 48px;
    border-radius: var(--radius-sm);
    color: var(--color-text-3);
    font-size: var(--text-sm);
    line-height: 20px;
  }

  .mobile-nav a:hover {
    background: var(--color-bg);
    color: var(--color-text-1);
  }

  .mobile-nav a[aria-current='page'] {
    color: var(--color-primary-active);
    font-weight: 650;
  }

  .mobile-nav__icon {
    width: var(--icon-md);
    height: var(--icon-md);
  }
}
</style>
