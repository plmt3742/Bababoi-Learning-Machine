<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import EmptyState from '../components/common/EmptyState.vue'
import ErrorState from '../components/common/ErrorState.vue'
import LoadingSkeleton from '../components/common/LoadingSkeleton.vue'
import StatusChip from '../components/common/StatusChip.vue'
import MarkdownRenderer from '../components/common/MarkdownRenderer.vue'
import QuestionBookShelf from '../components/question/QuestionBookShelf.vue'
import QuestionBookDetail from '../components/question/QuestionBookDetail.vue'
import HomeMascot from '../components/home/HomeMascot.vue'
import { listQuestions } from '../api/questions'
import { normalizeApiError } from '../api/errors'
import type { MasteryStatus, QuestionListItem } from '../api/types'
import { buildPrintQuery } from '../utils/printWorksheet'
import { buildShelfBooks } from '../utils/questionBooks'
import { masteryStatusLabel } from '../utils/question'
import { statusChipSpec } from '../utils/statusChip'
import { parseApiTime } from '../utils/time'

type SortOrder = 'created_at_desc' | 'created_at_asc'
type MenuName = 'status' | 'tag' | 'sort'

const PAGE_SIZE = 20

const STATUS_OPTIONS: { label: string; value: MasteryStatus | '' }[] = [
  { label: '全部掌握状态', value: '' },
  { label: '未掌握', value: 'unmastered' },
  { label: '复习中', value: 'reviewing' },
  { label: '已掌握', value: 'mastered' },
]

const SORT_OPTIONS: { label: string; value: SortOrder }[] = [
  { label: '最近录入', value: 'created_at_desc' },
  { label: '最早录入', value: 'created_at_asc' },
]

const route = useRoute()
const router = useRouter()

const keyword = ref('')
const subject = ref('')
const tag = ref('')
const masteryStatus = ref<MasteryStatus | ''>('')
const sort = ref<SortOrder>('created_at_desc')
const page = ref(1)
const openMenu = ref<MenuName | null>(null)
const shelfView = ref<'shelf' | 'list'>('shelf')
const searchInputRef = ref<HTMLInputElement | null>(null)

const items = ref<QuestionListItem[]>([])
const total = ref(0)
const loading = ref(true)
const errorMessage = ref('')
const errorCode = ref('')

const shelfItems = ref<QuestionListItem[]>([])
const shelfTotal = ref(0)
const shelfReady = ref(false)
const shelfBooks = computed(() => buildShelfBooks(shelfItems.value, shelfTotal.value))

const selectedBook = computed(
  () => shelfBooks.value.find((book) => book.key === (subject.value || 'all')) ?? null,
)

const overview = computed(
  () => shelfBooks.value.find((book) => book.key === 'all') ?? null,
)

const overviewUpdated = computed(() => {
  const latest = overview.value?.latest
  return latest ? formatRowTime(latest.created_at) : '暂无记录'
})

const weekBars = computed(() => {
  const today = new Date()
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6)
  const counts = Array.from({ length: 7 }, () => 0)

  for (const item of shelfItems.value) {
    const date = parseApiTime(item.created_at)
    if (Number.isNaN(date.getTime())) continue
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate())
    const index = Math.round((day.getTime() - start.getTime()) / 86_400_000)
    if (index >= 0 && index < 7) counts[index] += 1
  }

  const peak = Math.max(1, ...counts)
  return counts.map((count, index) => {
    const date = new Date(start.getTime() + index * 86_400_000)
    return {
      key: `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`,
      label: String(date.getDate()).padStart(2, '0'),
      count,
      height: `${Math.max(4, Math.round((count / peak) * 30))}px`,
    }
  })
})

const recentCount = computed(() => weekBars.value.reduce((sum, day) => sum + day.count, 0))
const activeDays = computed(() => weekBars.value.filter((day) => day.count > 0).length)
const peakDay = computed(() => Math.max(0, ...weekBars.value.map((day) => day.count)))

const weakestBook = computed(() => {
  const candidates = shelfBooks.value.filter((book) => book.key !== 'all' && book.count > 0)
  if (!candidates.length) return null
  return [...candidates].sort((a, b) => a.rate - b.rate || b.count - a.count)[0] ?? null
})

const weakestSegments = computed(() => {
  const book = weakestBook.value
  if (!book) return null
  const total = book.count || 1
  return {
    mastered: `${(book.mastered / total) * 100}%`,
    reviewing: `${(book.reviewing / total) * 100}%`,
    unmastered: `${(book.unmastered / total) * 100}%`,
  }
})

let requestToken = 0
let searchTimer: ReturnType<typeof setTimeout> | null = null
let pendingQueryKey: string | null = null

const hasActiveFilters = computed(
  () =>
    keyword.value.trim().length > 0 ||
    tag.value.trim().length > 0 ||
    (masteryStatus.value ?? '').length > 0,
)

const pageCount = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)))

const pageNumbers = computed<number[]>(() => {
  const count = pageCount.value
  if (count <= 5) return Array.from({ length: count }, (_, index) => index + 1)

  let start = Math.max(1, page.value - 2)
  const end = Math.min(count, start + 4)
  start = Math.max(1, end - 4)

  return Array.from({ length: end - start + 1 }, (_, index) => start + index)
})

const statusLabel = computed(
  () => STATUS_OPTIONS.find((option) => option.value === masteryStatus.value)?.label ?? '全部掌握状态',
)
const sortLabel = computed(
  () => SORT_OPTIONS.find((option) => option.value === sort.value)?.label ?? '最近录入',
)

const tagOptions = computed(() => {
  const pool = shelfItems.value.filter(
    (question) => !subject.value || question.subject === subject.value,
  )
  const counts = new Map<string, number>()
  for (const question of pool) {
    for (const entry of question.tags) {
      counts.set(entry.name, (counts.get(entry.name) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .sort(([leftName, left], [rightName, right]) => right - left || leftName.localeCompare(rightName))
    .map(([name, count]) => ({ name, count }))
})

const listMeta = computed(() => {
  const bookCount = selectedBook.value?.count ?? total.value
  if (hasActiveFilters.value) return `显示 ${total.value} 道 · 共 ${bookCount} 道`
  return `共 ${bookCount} 道`
})

const listTitle = computed(() => {
  const title = selectedBook.value?.title ?? '全部错题'
  return `${title} · ${hasActiveFilters.value ? '筛选结果' : '最近错题'}`
})

function readQueryValue(value: unknown): string {
  if (Array.isArray(value)) {
    const first = value[0]
    return typeof first === 'string' ? first : ''
  }
  return typeof value === 'string' ? value : ''
}

function readMasteryStatus(value: string): MasteryStatus | '' {
  if (value === 'unmastered' || value === 'reviewing' || value === 'mastered') return value
  return ''
}

function readSort(value: string): SortOrder {
  return value === 'created_at_asc' ? 'created_at_asc' : 'created_at_desc'
}

function syncFromRoute(): void {
  keyword.value = readQueryValue(route.query.q)
  subject.value = readQueryValue(route.query.subject)
  tag.value = readQueryValue(route.query.tag)
  masteryStatus.value = readMasteryStatus(readQueryValue(route.query.mastery_status))
  sort.value = readSort(readQueryValue(route.query.sort))

  const rawPage = Number.parseInt(readQueryValue(route.query.page), 10)
  page.value = Number.isFinite(rawPage) && rawPage > 1 ? rawPage : 1
}

function buildQuery(): Record<string, string> {
  const query: Record<string, string> = {}
  const trimmedKeyword = keyword.value.trim()
  const trimmedTag = tag.value.trim()

  if (trimmedKeyword) query.q = trimmedKeyword
  if (subject.value) query.subject = subject.value
  if (trimmedTag) query.tag = trimmedTag
  if (masteryStatus.value) query.mastery_status = masteryStatus.value
  if (sort.value !== 'created_at_desc') query.sort = sort.value
  if (page.value > 1) query.page = String(page.value)

  return query
}

function queryKey(query: Record<string, string>): string {
  return JSON.stringify(
    Object.entries(query)
      .filter(([, value]) => value.length > 0)
      .sort(([left], [right]) => left.localeCompare(right)),
  )
}

function routeQueryKey(): string {
  const entries: [string, string][] = []

  for (const [key, value] of Object.entries(route.query)) {
    const first = Array.isArray(value) ? value[0] : value
    if (typeof first === 'string' && first.length > 0) entries.push([key, first])
  }

  entries.sort(([left], [right]) => left.localeCompare(right))
  return JSON.stringify(entries)
}

function cancelSearchTimer(): void {
  if (searchTimer) {
    clearTimeout(searchTimer)
    searchTimer = null
  }
}

async function fetchQuestions(): Promise<void> {
  const token = ++requestToken
  loading.value = true
  errorMessage.value = ''
  errorCode.value = ''

  try {
    const result = await listQuestions({
      page: page.value,
      page_size: PAGE_SIZE,
      q: keyword.value.trim() || undefined,
      subject: subject.value || undefined,
      tag: tag.value.trim() || undefined,
      mastery_status: masteryStatus.value || undefined,
      sort: sort.value,
    })

    if (token !== requestToken) return

    items.value = result.items
    total.value = result.total
  } catch (cause) {
    if (token !== requestToken) return

    const apiError = normalizeApiError(cause)
    errorMessage.value = apiError.message
    errorCode.value = apiError.code
    items.value = []
    total.value = 0
  } finally {
    if (token === requestToken) loading.value = false
  }
}

async function commitFilters(resetPage: boolean): Promise<void> {
  if (resetPage && page.value !== 1) page.value = 1

  const nextQuery = buildQuery()
  const nextKey = queryKey(nextQuery)

  if (nextKey === routeQueryKey() || nextKey === pendingQueryKey) return

  pendingQueryKey = nextKey
  try {
    await router.replace({ query: nextQuery })
  } finally {
    pendingQueryKey = null
  }
}

function scheduleSearch(): void {
  cancelSearchTimer()
  searchTimer = setTimeout(() => {
    searchTimer = null
    void commitFilters(true)
  }, 300)
}

async function fetchShelf(): Promise<void> {
  try {
    const result = await listQuestions({ page: 1, page_size: 100, sort: 'created_at_desc' })
    shelfItems.value = result.items
    shelfTotal.value = result.total
    shelfReady.value = true
  } catch {
    shelfReady.value = false
  }
}

function tagsFor(nextSubject: string): Set<string> {
  const pool = shelfItems.value.filter(
    (question) => !nextSubject || question.subject === nextSubject,
  )
  return new Set(pool.flatMap((question) => question.tags.map((entry) => entry.name)))
}

function handleShelfSelect(key: string): void {
  const nextSubject = key === 'all' ? '' : key
  if (tag.value && shelfReady.value && !tagsFor(nextSubject).has(tag.value)) {
    cancelSearchTimer()
    tag.value = ''
  }
  subject.value = nextSubject
}

function chooseStatus(value: MasteryStatus | ''): void {
  masteryStatus.value = value
  openMenu.value = null
}

function chooseTag(name: string): void {
  tag.value = tag.value === name ? '' : name
  openMenu.value = null
}

function chooseSort(value: SortOrder): void {
  sort.value = value
  openMenu.value = null
}

function toggleSort(): void {
  sort.value = sort.value === 'created_at_desc' ? 'created_at_asc' : 'created_at_desc'
  openMenu.value = null
}

function toggleMenu(name: MenuName): void {
  openMenu.value = openMenu.value === name ? null : name
}

function handleDocumentPointer(event: PointerEvent): void {
  const target = event.target
  if (target instanceof Element && target.closest('.filter-chip-wrap')) return
  openMenu.value = null
}

function handleDocumentKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') openMenu.value = null
}

function clearFilters(): void {
  cancelSearchTimer()
  keyword.value = ''
  subject.value = ''
  tag.value = ''
  masteryStatus.value = ''
  sort.value = 'created_at_desc'
  page.value = 1
  void commitFilters(true)
}

function goCreate(): void {
  void router.push('/questions/new')
}

function focusListSearch(): void {
  const list = document.querySelector<HTMLElement>('.list')
  if (list) {
    const top = list.getBoundingClientRect().top + window.scrollY - 96
    window.scrollTo({ top: Math.max(0, top) })
  }
  window.setTimeout(() => searchInputRef.value?.focus({ preventScroll: true }), 60)
}

function goPrint(): void {
  void router.push({
    name: 'question-print',
    query: buildPrintQuery({
      q: keyword.value,
      subject: subject.value,
      tag: tag.value,
      mastery_status: masteryStatus.value,
    }),
  })
}

function handlePageChange(current: number): void {
  page.value = current
}

function pageAriaLabel(value: number): string {
  return value === page.value ? `第 ${value} 页，当前页` : `第 ${value} 页`
}

function formatRowTime(value: string): string {
  const date = parseApiTime(value)
  if (Number.isNaN(date.getTime())) return value
  const pad = (part: number): string => String(part).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

watch([keyword, tag], () => {
  scheduleSearch()
})

watch([subject, masteryStatus], () => {
  cancelSearchTimer()
  void commitFilters(true)
})

watch(sort, () => {
  cancelSearchTimer()
  void commitFilters(true)
})

watch(page, () => {
  void commitFilters(false)
})

watch(
  () => route.query,
  () => {
    syncFromRoute()
    void fetchQuestions()
  },
)

onMounted(() => {
  syncFromRoute()
  void fetchQuestions()
  void fetchShelf()
  document.addEventListener('pointerdown', handleDocumentPointer, true)
  document.addEventListener('keydown', handleDocumentKeydown)
})

onBeforeUnmount(() => {
  cancelSearchTimer()
  requestToken += 1
  document.removeEventListener('pointerdown', handleDocumentPointer, true)
  document.removeEventListener('keydown', handleDocumentKeydown)
})
</script>

<template>
  <div class="page">
    <header class="hero" aria-labelledby="question-book-page-title">
      <div class="hero__stage">
        <div class="hero__art" aria-hidden="true">
          <HomeMascot :outline-scale="1.03" />
        </div>
      </div>
      <div class="hero__sheet">
        <p class="hero__kicker">
          <span>错题概览</span>
          <span class="hero__kicker-sep" aria-hidden="true">·</span>
          <span class="hero__kicker-en">Question Books</span>
        </p>
        <h1 id="question-book-page-title">错题本</h1>
        <p v-if="shelfReady && overview" class="hero__summary">
          <span><b>{{ shelfBooks.length }}</b> 本错题本</span>
          <i class="hero__summary-sep" aria-hidden="true"></i>
          <span><b>{{ overview.count }}</b> 道错题</span>
          <i class="hero__summary-sep" aria-hidden="true"></i>
          <span><b>{{ overview.due }}</b> 待复习</span>
          <i class="hero__summary-sep" aria-hidden="true"></i>
          <span><b>{{ overview.rate }}%</b> 掌握率</span>
        </p>
        <p v-else class="hero__summary hero__summary--skeleton" aria-hidden="true">
          <span v-for="index in 4" :key="`summary-${index}`" class="hero__summary-sk"></span>
        </p>
        <p v-if="shelfReady" class="hero__subline">
          最近录入 <time class="hero__stamp">{{ overviewUpdated }}</time> · 点一本书查看最近错题
        </p>
        <p v-else class="hero__subline hero__subline--skeleton" aria-hidden="true"></p>
        <div class="hero__actions">
          <button class="btn btn--primary" type="button" @click="goCreate">
            <svg
              class="icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
            录入错题
          </button>
          <button class="btn btn--outline" type="button" @click="goPrint">
            <svg
              class="icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M6 9V3h12v6" />
              <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
              <path d="M6 14h12v7H6z" />
            </svg>
            导出打印卷
          </button>
        </div>
      </div>

      <aside
        v-if="shelfReady && overview"
        class="hero__side hero__side--left"
        aria-label="近七天错题录入"
      >
        <p class="hero__side-label">近 7 天</p>
        <p class="hero__side-value"><b>{{ recentCount }}</b><span>道新录入</span></p>
        <div class="hero__spark" aria-hidden="true">
          <span v-for="day in weekBars" :key="day.key" class="hero__spark-day">
            <i :class="{ 'is-zero': !day.count }" :style="{ height: day.height }"></i>
            <small>{{ day.label }}</small>
          </span>
        </div>
        <p class="hero__side-note">
          最近录入 <time class="hero__stamp">{{ overviewUpdated }}</time>
        </p>
        <div class="hero__side-rule" aria-hidden="true"></div>
        <p class="hero__side-caption">{{ activeDays }} 天有录入 · 单日最多 {{ peakDay }} 道</p>
      </aside>

      <aside
        v-if="shelfReady && weakestBook && weakestSegments"
        class="hero__side hero__side--right"
        aria-label="薄弱学科"
      >
        <p class="hero__side-label">薄弱学科</p>
        <p class="hero__side-value"><b>{{ weakestBook.title }}</b></p>
        <p class="hero__side-rate">{{ weakestBook.rate }}%<small>掌握率</small></p>
        <span class="hero__side-bar" aria-hidden="true">
          <i class="is-mastered" :style="{ width: weakestSegments.mastered }"></i>
          <i class="is-reviewing" :style="{ width: weakestSegments.reviewing }"></i>
          <i class="is-unmastered" :style="{ width: weakestSegments.unmastered }"></i>
        </span>
        <p class="hero__side-note">
          {{ weakestBook.count }} 道错题 · 待复习 {{ weakestBook.due }}
        </p>
        <div class="hero__side-rule" aria-hidden="true"></div>
        <p class="hero__side-caption">{{ weakestBook.sub }}</p>
        <button class="hero__side-link" type="button" @click="handleShelfSelect(weakestBook.key)">
          查看这本书 →
        </button>
      </aside>
    </header>

    <QuestionBookShelf
      :books="shelfBooks"
      :selected-key="subject || 'all'"
      :loading="!shelfReady"
      :view="shelfView"
      @select="handleShelfSelect"
      @update:view="shelfView = $event"
      @search="focusListSearch"
    />

    <QuestionBookDetail
      v-if="shelfReady && selectedBook"
      :book="selectedBook"
      @create="goCreate"
    />
    <div v-else class="detail-skeleton" aria-hidden="true">
      <span class="detail-skeleton__book sk"></span>
      <div class="detail-skeleton__body">
        <span class="sk sk-kicker"></span>
        <span class="sk sk-title"></span>
        <div class="detail-skeleton__metrics">
          <span class="sk sk-metric"></span>
          <span class="sk sk-metric"></span>
          <span class="sk sk-metric"></span>
          <span class="sk sk-metric sk-metric--last"></span>
        </div>
        <span class="sk sk-bar"></span>
        <span class="sk sk-card"></span>
      </div>
    </div>

    <section class="list" aria-labelledby="question-list-title">
      <div class="list-head">
        <span class="list-head__no" aria-hidden="true">03</span>
        <h2 id="question-list-title">{{ listTitle }}</h2>
        <span class="list-head__meta">{{ listMeta }}</span>
        <div class="list-head__tools">
          <label class="search">
            <span class="sr-only">搜索题干或标签</span>
            <svg
              class="icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4 4" />
            </svg>
            <input
              ref="searchInputRef"
              v-model="keyword"
              type="search"
              placeholder="搜索题干或标签"
              autocomplete="off"
            />
          </label>
          <button
            class="icon-btn"
            type="button"
            :aria-label="sort === 'created_at_desc' ? '切换为最早录入' : '切换为最近录入'"
            @click="toggleSort"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M7 4v16M4 17l3 3 3-3" />
              <path d="M14 7h6M14 12h5M14 17h4" />
            </svg>
          </button>
        </div>
      </div>

      <div class="filters">
        <div class="filter-chip-wrap">
          <button
            class="chip-btn"
            :class="{ 'is-active': masteryStatus }"
            type="button"
            aria-haspopup="listbox"
            :aria-expanded="openMenu === 'status'"
            @click="toggleMenu('status')"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M4 6h16M7 12h10M10 18h4" />
            </svg>
            {{ statusLabel }}
          </button>
          <div v-if="openMenu === 'status'" class="menu" role="listbox" aria-label="掌握状态">
            <button
              v-for="option in STATUS_OPTIONS"
              :key="option.value"
              class="menu__item"
              type="button"
              role="option"
              :aria-selected="option.value === masteryStatus"
              @click="chooseStatus(option.value)"
            >
              <span>{{ option.label }}</span>
              <svg
                v-if="option.value === masteryStatus"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                aria-hidden="true"
              >
                <path d="m5 12 4 4L19 6" />
              </svg>
            </button>
          </div>
        </div>

        <div class="filter-chip-wrap">
          <button
            class="chip-btn"
            :class="{ 'is-active': tag }"
            type="button"
            aria-haspopup="listbox"
            :aria-expanded="openMenu === 'tag'"
            @click="toggleMenu('tag')"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M4 20V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14" />
              <path d="M8 4v16M4 20h16" />
            </svg>
            {{ tag ? `#${tag}` : '按标签筛选' }}
          </button>
          <div v-if="openMenu === 'tag'" class="menu menu--tags" role="listbox" aria-label="标签">
            <button
              class="menu__item"
              type="button"
              role="option"
              :aria-selected="!tag"
              @click="chooseTag('')"
            >
              <span>全部标签</span>
            </button>
            <button
              v-for="option in tagOptions"
              :key="option.name"
              class="menu__item"
              type="button"
              role="option"
              :aria-selected="tag === option.name"
              @click="chooseTag(option.name)"
            >
              <span>#{{ option.name }}</span>
              <span class="menu__count">{{ option.count }}</span>
            </button>
            <p v-if="!tagOptions.length" class="menu__empty">当前错题本还没有标签</p>
          </div>
        </div>

        <div class="filter-chip-wrap">
          <button
            class="chip-btn"
            :class="{ 'is-active': sort !== 'created_at_desc' }"
            type="button"
            aria-haspopup="listbox"
            :aria-expanded="openMenu === 'sort'"
            @click="toggleMenu('sort')"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M4 7h16M4 12h10M4 17h6" />
            </svg>
            {{ sortLabel }}
          </button>
          <div v-if="openMenu === 'sort'" class="menu" role="listbox" aria-label="排序">
            <button
              v-for="option in SORT_OPTIONS"
              :key="option.value"
              class="menu__item"
              type="button"
              role="option"
              :aria-selected="option.value === sort"
              @click="chooseSort(option.value)"
            >
              <span>{{ option.label }}</span>
              <svg
                v-if="option.value === sort"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                aria-hidden="true"
              >
                <path d="m5 12 4 4L19 6" />
              </svg>
            </button>
          </div>
        </div>

        <button
          v-if="hasActiveFilters"
          class="chip-clear"
          type="button"
          @click="clearFilters"
        >
          清空筛选
        </button>
      </div>

      <LoadingSkeleton v-if="loading" variant="list" :rows="3" label="正在加载错题列表" />

      <ErrorState
        v-else-if="errorMessage"
        title="错题列表加载失败"
        :message="errorMessage"
        :code="errorCode"
        @retry="fetchQuestions"
      />

      <template v-else-if="items.length === 0">
        <EmptyState
          v-if="hasActiveFilters"
          title="没有匹配的错题"
          description="换一个关键词，或清空筛选条件后再试。"
          action-label="清空筛选"
          @action="clearFilters"
        />
        <EmptyState
          v-else-if="subject"
          title="这本错题本还没有题目"
          description="往这个学科录入第一道错题，书架会自动更新。"
          action-label="录入错题"
          @action="goCreate"
        />
        <EmptyState
          v-else
          title="还没有错题"
          description="录入第一道错题后，AI 会分析考点并生成 3 道相似题。"
          action-label="录入错题"
          @action="goCreate"
        />
      </template>

      <template v-else>
        <div class="rows">
          <RouterLink
            v-for="question in items"
            :key="question.id"
            :to="`/questions/${question.id}`"
            class="row"
            :aria-label="`查看错题：${question.excerpt}`"
          >
            <div class="row__main">
              <p class="row__subject">{{ question.subject }}</p>
              <div class="row__stem">
                <MarkdownRenderer :content="question.excerpt" />
              </div>
              <div class="row__foot">
                <ul v-if="question.tags.length" class="row__tags" aria-label="知识点">
                  <li v-for="entry in question.tags" :key="entry.id">
                    <span class="tag tag--point">{{ entry.name }}</span>
                  </li>
                </ul>
                <time class="row__time" :datetime="question.created_at">
                  {{ formatRowTime(question.created_at) }}
                </time>
              </div>
            </div>
            <div class="row__side">
              <StatusChip
                :label="masteryStatusLabel(question.mastery_status)"
                v-bind="statusChipSpec(question.mastery_status)"
              />
              <span class="row__go" aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.9"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="m9 5 7 7-7 7" />
                </svg>
              </span>
            </div>
          </RouterLink>
        </div>

        <nav v-if="pageCount > 1" class="pagination" aria-label="错题分页">
          <p>第 {{ page }} / {{ pageCount }} 页</p>
          <div class="pagination__controls">
            <button
              class="page-btn"
              type="button"
              :disabled="page <= 1"
              aria-label="上一页"
              @click="handlePageChange(page - 1)"
            >
              <svg
                class="icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="m15 6-6 6 6 6" />
              </svg>
            </button>

            <button
              v-for="pageNumber in pageNumbers"
              :key="pageNumber"
              class="page-btn"
              type="button"
              :aria-current="pageNumber === page ? 'page' : undefined"
              :aria-label="pageAriaLabel(pageNumber)"
              @click="handlePageChange(pageNumber)"
            >
              {{ pageNumber }}
            </button>

            <button
              class="page-btn"
              type="button"
              :disabled="page >= pageCount"
              aria-label="下一页"
              @click="handlePageChange(page + 1)"
            >
              <svg
                class="icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="m9 6 6 6-6 6" />
              </svg>
            </button>
          </div>
        </nav>
      </template>
    </section>
  </div>
</template>

<style scoped>
.page {
  display: block;
}

.hero {
  position: relative;
  margin: 0 0 var(--space-5);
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
  /* 用几何裁切而不是 mask：mask 在拖动/滚动重绘时会把画布顶部裁出直边。
     画布与裁切盒同为 340px，顶部完整；底部在纸面边缘处截断。 */
  -webkit-clip-path: inset(0 0 calc(100% - var(--hero-cover)) 0);
  clip-path: inset(0 0 calc(100% - var(--hero-cover)) 0);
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
  background: transparent;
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

.hero__summary {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: center;
  gap: 10px;
  margin: 8px 0 0;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 20px;
}

.hero__summary b {
  margin-right: 3px;
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 15px;
  font-weight: 650;
  letter-spacing: -0.02em;
}

.hero__summary-sep {
  width: 1px;
  height: 12px;
  align-self: center;
  background: var(--color-border-strong);
}

.hero__subline {
  margin: 6px 0 0;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.hero__stamp {
  font-family: var(--font-mono);
}

.hero__summary-sk {
  display: inline-block;
  width: 72px;
  height: 12px;
  border-radius: 2px;
  background: linear-gradient(90deg, #f2f3f5 25%, #e7eaee 37%, #f2f3f5 63%);
  background-size: 400% 100%;
  animation: skeleton-shimmer 1.3s ease infinite;
}

.hero__subline--skeleton {
  display: block;
  width: 220px;
  height: 10px;
  margin: 8px auto 0;
  border-radius: 2px;
  background: linear-gradient(90deg, #f2f3f5 25%, #e7eaee 37%, #f2f3f5 63%);
  background-size: 400% 100%;
  animation: skeleton-shimmer 1.3s ease infinite;
}



.hero__sheet h1 {
  margin: 0;
  font-size: 30px;
  line-height: 40px;
  font-weight: 650;
  letter-spacing: -0.012em;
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

.hero__side-value {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: 4px 0 0;
  color: var(--color-text-1);
  font-size: 12px;
  line-height: 1.2;
}

.hero__side-value b {
  font-family: var(--font-mono);
  font-size: 28px;
  font-weight: 650;
  letter-spacing: -0.03em;
}

.hero__side--right .hero__side-value b {
  font-family: var(--font-sans);
  font-size: 18px;
  font-weight: 650;
  letter-spacing: 0;
}

.hero__side-value span {
  color: var(--color-text-3);
  font-size: 12px;
}

.hero__spark {
  display: flex;
  align-items: flex-end;
  gap: 7px;
  width: 100%;
  height: 52px;
  margin-top: 10px;
}

.hero__spark-day {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  height: 100%;
}

.hero__spark-day i {
  display: block;
  width: 100%;
  max-width: 18px;
  border-radius: 2px 2px 0 0;
  background: var(--color-primary);
}

.hero__spark-day i.is-zero {
  background: var(--color-border);
}

.hero__spark-day small {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 9px;
  line-height: 12px;
}

.hero__side-note {
  margin: 8px 0 0;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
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
}

.hero__side-rate {
  display: flex;
  align-items: baseline;
  gap: 5px;
  margin: 2px 0 0;
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 24px;
  font-weight: 650;
  line-height: 1.1;
}

.hero__side-rate small {
  color: var(--color-text-3);
  font-family: var(--font-sans);
  font-size: 12px;
  font-weight: 400;
}

.hero__side-bar {
  display: flex;
  width: 100%;
  height: 4px;
  margin-top: 8px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-page-deep);
}

.hero__side-bar i {
  display: block;
  height: 100%;
}

.hero__side-bar .is-mastered {
  background: #1f9d63;
}

.hero__side-bar .is-reviewing {
  background: #d99a1e;
}

.hero__side-bar .is-unmastered {
  background: #d64545;
}

.hero__side-link {
  margin-top: 6px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-primary);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  pointer-events: auto;
}

.hero__side-link:hover {
  color: var(--color-primary-hover);
}

.detail-skeleton {
  display: grid;
  grid-template-columns: 290px minmax(0, 1fr);
  gap: 28px;
  align-items: center;
  min-height: 345px;
  margin-bottom: var(--space-5);
  padding: 18px 24px 20px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface-subtle);
}

.detail-skeleton__book {
  width: 200px;
  height: 250px;
  margin: 0 auto;
}

.detail-skeleton__body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.sk {
  display: block;
  border-radius: 2px;
  background: linear-gradient(90deg, #f2f3f5 25%, #e7eaee 37%, #f2f3f5 63%);
  background-size: 400% 100%;
  animation: skeleton-shimmer 1.3s ease infinite;
}

.sk-kicker {
  width: 66px;
  height: 10px;
}

.sk-title {
  width: 160px;
  height: 26px;
  margin-top: 2px;
}

.detail-skeleton__metrics {
  display: flex;
  gap: 28px;
  margin-top: 10px;
}

.sk-metric {
  width: 52px;
  height: 34px;
}

.sk-metric--last {
  width: 112px;
  margin-left: auto;
}

.sk-bar {
  width: 100%;
  height: 8px;
  margin-top: 10px;
}

.sk-card {
  width: 100%;
  height: 92px;
  margin-top: 12px;
}

@keyframes skeleton-shimmer {
  0% {
    background-position: 100% 50%;
  }
  100% {
    background-position: 0 50%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sk,
  .sk-num,
  .hero__summary-sk,
  .hero__subline--skeleton {
    animation: none;
  }
}

.list {
  display: block;
  margin-top: var(--space-4);
}

.list-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}

.list-head__no {
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.list-head h2 {
  margin: 0;
  font-size: 16px;
  line-height: 24px;
  font-weight: 650;
  letter-spacing: -0.01em;
}

.list-head__meta {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 13px;
}

.list-head__tools {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.search {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 260px;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text-3);
}

.search:focus-within {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px rgba(22, 93, 255, 0.1);
}

.search .icon {
  width: 14px;
  height: 14px;
  flex: none;
}

.search input {
  width: 100%;
  min-width: 0;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--color-text-1);
  font: inherit;
  font-size: 13px;
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  background: var(--color-surface);
  color: var(--color-text-2);
  cursor: pointer;
}

.icon-btn:hover {
  border-color: var(--color-primary-border);
  color: var(--color-primary);
}

.icon-btn svg {
  width: 15px;
  height: 15px;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.filter-chip-wrap {
  position: relative;
}

.chip-btn,
.chip-clear {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  color: var(--color-text-2);
  font-size: 13px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
}

.chip-btn:hover,
.chip-clear:hover {
  border-color: var(--color-primary-border);
  color: var(--color-primary);
}

.chip-btn.is-active,
.chip-btn[aria-expanded='true'] {
  border-color: var(--color-primary);
  background: var(--color-primary-softer);
  color: var(--color-primary);
}

.chip-btn svg {
  width: 13px;
  height: 13px;
}

.chip-clear {
  border-color: transparent;
  background: transparent;
  color: var(--color-text-3);
}

.menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 40;
  min-width: 190px;
  padding: 4px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  box-shadow: 0 10px 28px rgba(20, 28, 45, 0.14);
}

.menu--tags {
  min-width: 220px;
  max-height: 280px;
  overflow-y: auto;
}

.menu__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  height: 32px;
  padding: 0 8px;
  border: 0;
  background: transparent;
  color: var(--color-text-2);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.menu__item:hover {
  background: var(--color-fill-2, #f2f3f5);
  color: var(--color-text-1);
}

.menu__item[aria-selected='true'] {
  color: var(--color-primary);
}

.menu__item svg {
  width: 13px;
  height: 13px;
  flex: none;
}

.menu__count {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
}

.menu__empty {
  margin: 0;
  padding: 10px 8px;
  color: var(--color-text-3);
  font-size: 12px;
}

.rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 14px 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  color: inherit;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.row:hover {
  border-color: var(--color-border-strong);
  background: var(--color-surface-subtle);
  color: inherit;
}

.row:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.row__main {
  flex: 1;
  min-width: 0;
}

.row__subject {
  margin: 0;
  color: var(--color-text-2);
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
}

.row__stem {
  max-height: 44px;
  margin-top: 2px;
  overflow: hidden;
  color: var(--color-text-1);
  font-size: 14px;
  line-height: 22px;
}

.row__stem :deep(p) {
  margin: 0;
}

.row__stem :deep(.katex) {
  font-size: 0.95em;
}

.row__foot {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
}

.row__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.row__time {
  margin-left: auto;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 12px;
  white-space: nowrap;
}

.row__side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  flex: none;
  padding-top: 2px;
}

.row__go {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border: 1px solid var(--color-border);
  border-radius: 50%;
  background: var(--color-surface);
  color: var(--color-text-3);
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease,
    transform 0.15s ease;
}

.row__go svg {
  width: 14px;
  height: 14px;
}

.row:hover .row__go {
  border-color: var(--color-primary-border);
  background: var(--color-primary-softer);
  color: var(--color-primary-hover);
  transform: translateX(2px);
}

.pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: var(--space-4);
  color: var(--color-text-3);
  font-size: 12px;
}

.pagination p {
  margin: 0;
}

.pagination__controls {
  display: flex;
  align-items: center;
  gap: 4px;
}

.page-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 28px;
  padding: 0 6px;
  border: 1px solid var(--color-border);
  border-radius: 3px;
  background: var(--color-surface);
  color: var(--color-text-2);
  font-size: 12px;
  cursor: pointer;
}

.page-btn:hover:not(:disabled) {
  border-color: var(--color-primary-border);
  color: var(--color-primary);
}

.page-btn[aria-current='page'] {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: #fff;
}

.page-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.page-btn .icon {
  width: 13px;
  height: 13px;
}

@media (max-width: 1024px) {
  .hero__side {
    display: none;
  }
}

@media (max-width: 900px) {
  .detail-skeleton {
    grid-template-columns: 190px minmax(0, 1fr);
    gap: 18px;
    padding: 16px 18px;
  }

  .detail-skeleton__book {
    width: 150px;
    height: 210px;
  }

  .list-head {
    flex-wrap: wrap;
    row-gap: 8px;
  }

  .list-head h2,
  .list-head__meta {
    white-space: nowrap;
  }

  .list-head__tools {
    width: 100%;
    margin-left: 0;
  }

  .search {
    flex: 1;
    width: auto;
    min-width: 0;
  }
}

@media (max-width: 640px) {
  .detail-skeleton {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    padding: 14px 16px;
  }

  .detail-skeleton__book {
    width: 150px;
    height: 190px;
  }

  .hero__stage {
    height: 240px;
  }

  .hero__art {
    --hero-cover: 166px;
    top: 0;
    bottom: auto;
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
    gap: 8px;
  }

  .hero__summary-sep {
    display: none;
  }

  .row {
    gap: 10px;
    padding: 12px;
  }

  .row__side {
    gap: 6px;
  }

  .row__time {
    font-size: 11px;
  }
}
</style>
