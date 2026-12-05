<script setup lang="ts">
import { RouterLink } from 'vue-router'
import type { NavTrailCrumb } from '../../composables/useNavTrail'

withDefaults(
  defineProps<{
    crumbs: NavTrailCrumb[]
    variant?: 'inline' | 'row'
  }>(),
  { variant: 'inline' },
)
</script>

<template>
  <TransitionGroup
    name="nav-trail"
    tag="ol"
    class="nav-trail"
    :class="`nav-trail--${variant}`"
    :aria-label="crumbs.length ? '当前位置' : undefined"
    appear
  >
    <li
      v-for="(crumb, index) in crumbs"
      :key="crumb.key"
      class="nav-trail__item"
      :style="{ '--crumb-index': index }"
    >
      <span class="nav-trail__clip">
        <span class="nav-trail__seam" aria-hidden="true">
          <svg
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="m4.5 2.5 3.5 3.5-3.5 3.5" />
          </svg>
        </span>
        <RouterLink v-if="crumb.to" class="nav-trail__link" :to="crumb.to" :title="crumb.title">
          {{ crumb.label }}
        </RouterLink>
        <span
          v-else
          class="nav-trail__link nav-trail__link--current"
          :aria-current="crumb.current ? 'location' : undefined"
          :title="crumb.title"
        >
          {{ crumb.label }}
        </span>
      </span>
    </li>
  </TransitionGroup>
</template>

<style scoped>
.nav-trail {
  display: flex;
  align-items: center;
  min-width: 0;
  margin: 0;
  padding: 0;
  overflow: hidden;
  list-style: none;
}

.nav-trail--inline {
  flex: 0 1 auto;
  max-width: min(360px, 32vw);
}

.nav-trail--row {
  flex: 1 1 auto;
}

.nav-trail__item {
  display: inline-grid;
  grid-template-columns: 1fr;
  min-width: 0;
  overflow: hidden;
  transition: grid-template-columns 0.34s cubic-bezier(0.22, 1, 0.36, 1);
  transition-delay: calc(var(--crumb-index, 0) * 28ms);
}

.nav-trail__clip {
  display: inline-flex;
  align-items: center;
  min-width: 0;
  transition:
    opacity 0.2s ease,
    transform 0.3s cubic-bezier(0.22, 1, 0.36, 1);
  transition-delay: calc(var(--crumb-index, 0) * 28ms);
}

.nav-trail__seam {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 26px;
  color: var(--color-border-strong);
}

.nav-trail__seam svg {
  width: 10px;
  height: 10px;
}

.nav-trail__link {
  display: inline-flex;
  align-items: center;
  min-width: 0;
  max-width: 220px;
  height: 26px;
  padding: 0 5px;
  overflow: hidden;
  border-radius: var(--radius-sm);
  color: var(--color-text-2);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition:
    background-color 0.16s ease,
    color 0.16s ease;
}

.nav-trail__link:hover {
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
}

.nav-trail__link--current {
  color: var(--color-text-1);
  font-weight: 600;
}

.nav-trail__link--current:hover {
  background: transparent;
  color: var(--color-text-1);
}

.nav-trail-enter-from,
.nav-trail-leave-to {
  grid-template-columns: 0fr;
}

.nav-trail-enter-from .nav-trail__clip,
.nav-trail-leave-to .nav-trail__clip {
  opacity: 0;
  transform: translateX(-5px);
}

@media (prefers-reduced-motion: reduce) {
  .nav-trail__item,
  .nav-trail__clip {
    transition: none;
  }
}
</style>
