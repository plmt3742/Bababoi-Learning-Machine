<script setup lang="ts">
import { RouterLink, type RouteLocationRaw } from 'vue-router'

defineProps<{
  index: string
  title: string
  titleId?: string
  meta?: string
  actionLabel?: string
  actionTo?: RouteLocationRaw
}>()
</script>

<template>
  <header class="section-head">
    <span class="section-head__no" aria-hidden="true">{{ index }}</span>
    <h2 v-if="titleId" :id="titleId">{{ title }}</h2>
    <h2 v-else>{{ title }}</h2>
    <span v-if="meta" class="section-head__meta">{{ meta }}</span>
    <slot name="actions">
      <RouterLink
        v-if="actionLabel && actionTo"
        class="section-head__link"
        :to="actionTo"
      >
        {{ actionLabel }}
      </RouterLink>
    </slot>
  </header>
</template>

<style scoped>
.section-head {
  position: relative;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
  padding: 0 0 10px 11px;
}

.section-head::before {
  content: '';
  position: absolute;
  top: 3px;
  left: 0;
  width: 3px;
  height: 22px;
  border-radius: 2px;
  background: var(--color-primary);
}

.section-head__no {
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  line-height: 28px;
  letter-spacing: 0.08em;
}

.section-head h2 {
  margin: 0;
  font-size: 20px;
  line-height: 28px;
  font-weight: 650;
  letter-spacing: -0.01em;
}

.section-head__meta {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 20px;
  letter-spacing: 0.06em;
  white-space: nowrap;
}

.section-head__link {
  margin-left: auto;
  color: var(--color-primary-active);
  font-size: 12px;
  line-height: 20px;
  font-weight: 500;
  white-space: nowrap;
}

.section-head__link:hover {
  color: var(--color-primary);
}

@media (max-width: 767px) {
  .section-head {
    gap: 4px 8px;
    padding-bottom: 8px;
  }

  .section-head h2 {
    font-size: 18px;
    line-height: 26px;
  }

  .section-head__meta {
    margin-left: auto;
  }

  .section-head__link {
    display: none;
  }
}
</style>
