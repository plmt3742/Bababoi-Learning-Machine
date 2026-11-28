<template>
  <div class="home-skeleton" role="status" aria-live="polite" aria-label="正在加载学习概览">
    <span class="sr-only">正在加载学习概览…</span>

    <div class="sk-workbench">
      <div class="sk-workbench__head">
        <span class="sk sk--kicker" />
        <span class="sk sk--title" />
      </div>
      <div class="sk-workbench__body">
        <div class="sk-workbench__left">
          <span class="sk sk--label" />
          <span class="sk sk--big" />
          <span class="sk sk--line" />
          <span class="sk sk--button" />
        </div>
        <div class="sk-workbench__right">
          <span class="sk sk--label" />
          <span class="sk sk--chart" />
          <span class="sk sk--label" />
          <span class="sk sk--big" />
        </div>
      </div>
      <div class="sk-recent">
        <span class="sk sk--label" />
        <span class="sk sk--question" />
      </div>
    </div>

    <div class="sk-panels">
      <div v-for="index in 2" :key="`panel-${index}`" class="sk-panel">
        <span class="sk sk--panel-title" />
        <span v-for="row in 4" :key="`row-${index}-${row}`" class="sk sk--panel-row" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.home-skeleton {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.sk {
  display: block;
  border-radius: var(--radius-sm);
  background: var(--color-page-deep);
  animation: home-skeleton-pulse 1.8s ease-in-out infinite;
}

.sk-workbench {
  padding: var(--space-7);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}

.sk-workbench__head {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.sk--kicker {
  width: 28%;
  height: 14px;
}

.sk--title {
  width: 34%;
  height: 34px;
}

.sk-workbench__body {
  display: grid;
  grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
  margin-top: var(--space-6);
  border-top: 1px solid var(--color-border);
}

.sk-workbench__left {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-6) var(--space-7) var(--space-2) 0;
  border-right: 1px solid var(--color-border);
}

.sk-workbench__right {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-6) 0 var(--space-2) var(--space-7);
}

.sk--label {
  width: 24%;
  height: 14px;
}

.sk--big {
  width: 38%;
  height: 40px;
}

.sk--line {
  width: 72%;
  height: 14px;
}

.sk--button {
  width: 58%;
  height: 40px;
  margin-top: var(--space-2);
}

.sk--chart {
  width: 100%;
  height: 72px;
}

.sk-recent {
  margin-top: var(--space-5);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-border);
}

.sk--question {
  width: 100%;
  height: 88px;
  margin-top: var(--space-2);
}

.sk-panels {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  align-items: start;
  gap: var(--space-4);
}

.sk-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-5);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}

.sk--panel-title {
  width: 34%;
  height: 18px;
  margin-bottom: var(--space-1);
}

.sk--panel-row {
  width: 100%;
  height: 44px;
}

@keyframes home-skeleton-pulse {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0.45;
  }
}

@media (max-width: 1023px) {
  .sk-panels {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 767px) {
  .home-skeleton {
    gap: var(--space-3);
  }

  .sk-workbench {
    padding: var(--space-5);
  }

  .sk-workbench__body {
    grid-template-columns: minmax(0, 1fr);
  }

  .sk-workbench__left {
    padding: var(--space-5) 0;
    border-right: 0;
    border-bottom: 1px solid var(--color-border);
  }

  .sk-workbench__right {
    padding: var(--space-5) 0 0;
  }

  .sk--chart {
    height: 56px;
  }

  .sk-panels {
    gap: var(--space-3);
  }

  .sk-panel {
    padding: var(--space-4);
  }
}

@media (prefers-reduced-motion: reduce) {
  .sk {
    animation: none;
  }
}
</style>
