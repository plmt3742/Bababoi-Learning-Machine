<template>
  <div class="stats-skeleton" role="status" aria-live="polite" aria-label="正在加载统计数据">
    <span class="sr-only">正在加载统计数据…</span>

    <section class="sk-hero" aria-hidden="true">
      <div class="sk-hero__main">
        <div class="sk-hero__top">
          <span class="sk sk--kicker"></span>
          <span class="sk sk--tools"></span>
        </div>
        <span class="sk sk--title"></span>
        <span class="sk sk--desc"></span>
        <span class="sk sk--diagnosis"></span>
        <span class="sk sk--actions"></span>
      </div>
      <aside class="sk-hero__panel">
        <div class="sk-hero__panel-head">
          <span class="sk sk--label"></span>
          <span class="sk sk--meta"></span>
        </div>
        <span class="sk sk--mastery-number"></span>
        <span class="sk sk--mastery-note"></span>
        <span class="sk sk--bar"></span>
        <span class="sk sk--legend"></span>
        <div class="sk-hero__facts">
          <span v-for="index in 3" :key="index" class="sk sk--fact" />
        </div>
      </aside>
    </section>

    <section class="sk-section" aria-hidden="true">
      <div class="sk-section__head">
        <span class="sk sk--section"></span>
        <span class="sk sk--meta"></span>
      </div>
      <div class="sk-cards">
        <span v-for="index in 3" :key="index" class="sk-card" />
      </div>
    </section>

    <div class="sk-next" aria-hidden="true">
      <span class="sk sk--label"></span>
      <span class="sk sk--next-body"></span>
      <span class="sk sk--next-go"></span>
    </div>

    <section class="sk-section" aria-hidden="true">
      <div class="sk-section__head">
        <span class="sk sk--section"></span>
        <span class="sk sk--meta"></span>
      </div>
      <div class="sk-trend">
        <span class="sk sk--chart"></span>
      </div>
    </section>
  </div>
</template>

<style scoped>
.stats-skeleton {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.sk-hero {
  display: grid;
  grid-template-columns: minmax(0, 1.32fr) minmax(300px, 0.68fr);
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}

.sk-hero__main {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  padding: 24px 30px 26px;
}

.sk-hero__top,
.sk-hero__panel-head,
.sk-section__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.sk-hero__panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  padding: 20px 24px;
  border-left: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
}

.sk-hero__facts {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin-top: auto;
  padding-top: 16px;
  border-top: 1px solid var(--color-border);
}

.sk-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sk-cards {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sk-card {
  display: block;
  height: 92px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: linear-gradient(90deg, #f7f8fa 25%, #eef0f4 37%, #f7f8fa 63%);
  background-size: 400% 100%;
  animation: stats-skeleton-shimmer 1.3s ease infinite;
}

.sk-next {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 64px;
  padding: 14px 20px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface-subtle);
}

.sk-trend {
  padding: 20px 24px 24px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}

.sk {
  display: block;
  border-radius: 3px;
  background: linear-gradient(90deg, #f2f3f5 25%, #e7eaee 37%, #f2f3f5 63%);
  background-size: 400% 100%;
  animation: stats-skeleton-shimmer 1.3s ease infinite;
}

.sk--kicker {
  width: 112px;
  height: 12px;
}

.sk--tools {
  width: 128px;
  height: 28px;
}

.sk--title {
  width: 190px;
  height: 38px;
}

.sk--desc {
  width: min(420px, 72%);
  height: 15px;
}

.sk--diagnosis {
  width: min(420px, 82%);
  height: 40px;
}

.sk--actions {
  width: 260px;
  height: 40px;
  margin-top: 2px;
}

.sk--label {
  width: 64px;
  height: 12px;
}

.sk--meta {
  width: 82px;
  height: 10px;
}

.sk--mastery-number {
  width: 112px;
  height: 44px;
}

.sk--mastery-note {
  width: 72%;
  height: 12px;
}

.sk--bar {
  width: 100%;
  height: 6px;
}

.sk--legend {
  width: 82%;
  height: 14px;
}

.sk--fact {
  height: 36px;
}

.sk--section {
  width: 132px;
  height: 20px;
}

.sk--next-body {
  width: min(360px, 60vw);
  height: 18px;
}

.sk--next-go {
  width: 64px;
  height: 20px;
  margin-left: auto;
}

.sk--chart {
  height: 220px;
}

@keyframes stats-skeleton-shimmer {
  0% {
    background-position: 100% 50%;
  }

  100% {
    background-position: 0 50%;
  }
}

@media (max-width: 1023px) {
  .sk-hero {
    grid-template-columns: minmax(0, 1fr);
  }

  .sk-hero__panel {
    border-top: 1px solid var(--color-border);
    border-left: 0;
  }
}

@media (max-width: 767px) {
  .stats-skeleton {
    gap: var(--space-3);
  }

  .sk-hero__main {
    padding: 20px 18px 22px;
  }

  .sk-hero__panel {
    padding: 18px;
  }

  .sk--title {
    width: 150px;
    height: 30px;
  }

  .sk--desc {
    width: 92%;
  }

  .sk--diagnosis {
    width: 100%;
  }

  .sk--actions {
    width: 100%;
  }

  .sk-card {
    height: 118px;
  }

  .sk-next {
    align-items: flex-start;
    flex-wrap: wrap;
    padding: 13px 16px;
  }

  .sk--next-body {
    width: 100%;
  }

  .sk--next-go {
    margin-left: 0;
  }

  .sk-trend {
    padding: var(--space-4);
  }

  .sk--chart {
    height: 180px;
  }
}
</style>
