<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch, watchEffect } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import EmptyState from '../components/common/EmptyState.vue'
import ErrorState from '../components/common/ErrorState.vue'
import LoadingSkeleton from '../components/common/LoadingSkeleton.vue'
import SectionHead from '../components/common/SectionHead.vue'
import StatusChip from '../components/common/StatusChip.vue'
import HomePulseChart from '../components/home/HomePulseChart.vue'
import DueReviewRow from '../components/practice/DueReviewRow.vue'
import PracticeLaunchHero from '../components/practice/PracticeLaunchHero.vue'
import PracticeQuestionCard from '../components/practice/PracticeQuestionCard.vue'
import PracticeResultPanel from '../components/practice/PracticeResultPanel.vue'
import { normalizeApiError } from '../api/errors'
import { createPracticeRecord, getDuePractice } from '../api/practice'
import { getQuestion, updateQuestion } from '../api/questions'
import { getStatsOverview } from '../api/stats'
import type {
  Analysis,
  GeneratedQuestion,
  MasteryStatus,
  PracticeDueItem,
  QuestionDetail,
  StatsOverview,
} from '../api/types'
import {
  formatPracticeClock,
  masteryStatusForResults,
  parsePracticeId,
  type PracticeResultItem,
} from '../utils/practice'
import {
  fillRecentSevenDays,
  formatAccuracy,
  summarizeTrend,
} from '../utils/stats'
import { clearOrbStatus, setOrbStatus } from '../composables/useOrbStatus'
import {
  buildQuestionTrailCrumbs,
  clearNavTrail,
  setNavTrail,
} from '../composables/useNavTrail'

const SESSION_LIMIT = 6

const route = useRoute()
const router = useRouter()

const question = ref<QuestionDetail | null>(null)
const loading = ref(true)
const notFound = ref(false)
const errorMessage = ref('')
const errorCode = ref('')

const currentIndex = ref(0)
const results = ref<PracticeResultItem[]>([])
const finished = ref(false)
const submitting = ref(false)
const submitError = ref('')
const lastGrade = ref<boolean | null>(null)
const lastUserAnswer = ref<string | null>(null)

const masteryStatus = ref<MasteryStatus | null>(null)
const masterySyncing = ref(false)
const masteryError = ref('')
const masterySynced = ref(false)

const dueItems = ref<PracticeDueItem[]>([])
const dueTotal = ref(0)
const dueLoading = ref(false)
const dueRefreshing = ref(false)
const dueError = ref('')
const dueUnavailable = ref(false)
const dueMode = ref(false)
const dueSessionQuestions = ref<GeneratedQuestion[]>([])
const dueSyncedParents = ref(0)
const dueAnalysis = ref(new Map<number, Analysis | null>())

const stats = ref<StatsOverview | null>(null)
const statsLoading = ref(true)
const statsRefreshing = ref(false)
const statsError = ref('')

const elapsedSeconds = ref(0)
let timerId: number | null = null
let questionStartedAt = 0
let loadToken = 0
let dueToken = 0
let dueAnalysisToken = 0
let masteryToken = 0
let statsToken = 0
let autoStarted = false

const rawQuestionId = computed<string>(() => {
  const raw: string | string[] | undefined = route.params.id
  if (Array.isArray(raw)) return raw[0] ?? ''
  return raw ?? ''
})

const hasQuestionParam = computed(() => rawQuestionId.value.length > 0)
const parentQuestionId = computed(() => parsePracticeId(rawQuestionId.value))
const practiceQuestions = computed<GeneratedQuestion[]>(() => {
  if (dueMode.value) return dueSessionQuestions.value
  const items = question.value?.generated_questions ?? []
  return items.filter((item) => item.content_md.trim().length > 0)
})
const currentQuestion = computed<GeneratedQuestion | null>(() => {
  if (finished.value) return null
  return practiceQuestions.value.at(currentIndex.value) ?? null
})
const dueParentByGenerated = computed(
  () => new Map(dueItems.value.map((item) => [item.generated_question.id, item.parent.id])),
)
const currentAnalysis = computed<Analysis | null>(() => {
  if (!dueMode.value) return question.value?.analysis ?? null
  const current = currentQuestion.value
  if (!current) return null
  const parentId = dueParentByGenerated.value.get(current.id)
  return parentId === undefined ? null : (dueAnalysis.value.get(parentId) ?? null)
})
const totalQuestions = computed(() => practiceQuestions.value.length)
const correctCount = computed(() => results.value.filter((item) => item.is_correct).length)
const wrongCount = computed(() => results.value.filter((item) => !item.is_correct).length)
const elapsedLabel = computed(() => formatPracticeClock(elapsedSeconds.value))

const sessionSubject = computed(() =>
  dueMode.value ? '今日混刷' : (question.value?.subject ?? '专项练习'),
)
const sessionTitle = computed(() => (dueMode.value ? '今日待复习混刷' : '逐题练习'))
const sessionDescription = computed(() =>
  dueMode.value
    ? `本轮 ${totalQuestions.value} 道来自今日待复习队列；作答后自评，掌握状态会按原题分别同步。`
    : '逐题作答、查看答案后自评；每题用时自动记录，提交后进入下一题。',
)

const duePreview = computed(() => dueItems.value.slice(0, SESSION_LIMIT))
const dueRoundCount = computed(() => Math.min(SESSION_LIMIT, dueItems.value.length))

const trendPoints = computed(() => fillRecentSevenDays(stats.value?.recent_trend ?? []))
const week = computed(() => summarizeTrend(trendPoints.value))
const topWeak = computed(() => stats.value?.weak_knowledge_points[0] ?? null)
const weekAccuracyText = computed(() => formatAccuracy(week.value.accuracy, week.value.practiceCount))

const hubBusy = computed(() => statsRefreshing.value || dueRefreshing.value)
const hubLoading = computed(() => statsLoading.value || dueLoading.value)

function stopTimer(): void {
  if (timerId !== null) {
    window.clearInterval(timerId)
    timerId = null
  }
}

function startTimer(): void {
  stopTimer()
  questionStartedAt = Date.now()
  elapsedSeconds.value = 0
  timerId = window.setInterval(() => {
    elapsedSeconds.value = Math.min(3600, Math.floor((Date.now() - questionStartedAt) / 1000))
  }, 1000)
}

function readElapsedSeconds(): number {
  if (questionStartedAt <= 0) return 0
  return Math.max(0, Math.min(3600, Math.floor((Date.now() - questionStartedAt) / 1000)))
}

function resetAttempt(): void {
  masteryToken += 1
  currentIndex.value = 0
  results.value = []
  finished.value = false
  submitting.value = false
  submitError.value = ''
  lastGrade.value = null
  lastUserAnswer.value = null
  masteryStatus.value = null
  masterySyncing.value = false
  masteryError.value = ''
  masterySynced.value = false
  dueSyncedParents.value = 0
  stopTimer()
  questionStartedAt = 0
  elapsedSeconds.value = 0
}

function resetSession(): void {
  resetAttempt()
  dueMode.value = false
  dueSessionQuestions.value = []
  dueAnalysis.value = new Map()
  dueAnalysisToken += 1
}

async function loadPracticeStats(mode: 'initial' | 'refresh'): Promise<void> {
  const token = ++statsToken
  statsError.value = ''

  if (mode === 'initial') statsLoading.value = true
  else statsRefreshing.value = true

  try {
    const result = await getStatsOverview()
    if (token !== statsToken) return
    stats.value = result
  } catch (cause) {
    if (token !== statsToken) return
    statsError.value = normalizeApiError(cause).message
  } finally {
    if (token === statsToken) {
      statsLoading.value = false
      statsRefreshing.value = false
    }
  }
}

async function loadDuePractice(mode: 'initial' | 'refresh' = 'initial'): Promise<void> {
  const token = ++dueToken
  dueError.value = ''

  if (mode === 'initial') dueLoading.value = true
  else dueRefreshing.value = true

  try {
    const result = await getDuePractice({ limit: 20 })
    if (token !== dueToken) return
    dueUnavailable.value = false
    dueItems.value = result.items
    dueTotal.value = result.total
  } catch (cause) {
    if (token !== dueToken) return
    const apiError = normalizeApiError(cause)
    if (apiError.status === 404) {
      dueUnavailable.value = true
      dueItems.value = []
      dueTotal.value = 0
    } else {
      dueError.value = apiError.message
    }
  } finally {
    if (token === dueToken) {
      dueLoading.value = false
      dueRefreshing.value = false
      if (mode === 'initial') maybeAutoStartDue()
    }
  }
}

function maybeAutoStartDue(): void {
  if (autoStarted || route.query.start !== 'due') return
  if (dueMode.value || dueItems.value.length === 0) return

  autoStarted = true
  startDuePractice()
  void router.replace({ path: '/practice' })
}

async function loadDueAnalyses(parentIds: number[]): Promise<void> {
  const token = ++dueAnalysisToken
  const entries = await Promise.all(
    parentIds.map(async (parentId) => {
      try {
        const detail = await getQuestion(parentId)
        return [parentId, detail.analysis] as const
      } catch {
        return [parentId, null] as const
      }
    }),
  )
  if (token !== dueAnalysisToken || !dueMode.value) return
  dueAnalysis.value = new Map(entries)
}

function startDuePractice(): void {
  const queue = dueItems.value.slice(0, SESSION_LIMIT)
  if (queue.length === 0) return

  dueSessionQuestions.value = queue.map((item) => item.generated_question)
  dueMode.value = true
  dueAnalysis.value = new Map()
  resetAttempt()
  void loadDueAnalyses([...new Set(queue.map((item) => item.parent.id))])
  window.scrollTo({ top: 0 })
}

function retryMasterySync(): void {
  if (dueMode.value) void syncDueMastery()
  else void syncMastery()
}

async function loadPractice(): Promise<void> {
  const id = parentQuestionId.value
  const token = ++loadToken

  question.value = null
  resetSession()
  loading.value = true
  notFound.value = false
  errorMessage.value = ''
  errorCode.value = ''

  if (id === null) {
    loading.value = false
    notFound.value = hasQuestionParam.value
    void loadPracticeStats('initial')
    void loadDuePractice('initial')
    return
  }

  try {
    const detail = await getQuestion(id, { includeGenerated: true })
    if (token !== loadToken) return
    question.value = detail
  } catch (cause) {
    if (token !== loadToken) return

    const apiError = normalizeApiError(cause)
    if (apiError.status === 404) {
      notFound.value = true
    } else {
      errorMessage.value = apiError.message
      errorCode.value = apiError.code
    }
  } finally {
    if (token === loadToken) loading.value = false
  }
}

async function syncMastery(): Promise<void> {
  const id = parentQuestionId.value
  if (id === null || results.value.length === 0 || masterySyncing.value) return

  const token = ++masteryToken
  masterySyncing.value = true
  masteryError.value = ''

  try {
    const nextStatus = masteryStatusForResults(results.value)
    const updated = await updateQuestion(id, { mastery_status: nextStatus })
    if (token !== masteryToken) return

    masteryStatus.value = updated.mastery_status
    masterySynced.value = true
    if (question.value) {
      question.value = { ...question.value, mastery_status: updated.mastery_status }
    }
  } catch (cause) {
    if (token !== masteryToken) return

    masteryError.value = normalizeApiError(cause).message
    masterySynced.value = false
  } finally {
    if (token === masteryToken) masterySyncing.value = false
  }
}

async function syncDueMastery(): Promise<void> {
  if (!dueMode.value || results.value.length === 0 || masterySyncing.value) return

  const parentByGenerated = new Map(
    dueItems.value.map((item) => [item.generated_question.id, item.parent.id]),
  )
  const grouped = new Map<number, PracticeResultItem[]>()

  for (const result of results.value) {
    const parentId = parentByGenerated.get(result.generated_question_id)
    if (parentId === undefined) continue
    const list = grouped.get(parentId) ?? []
    list.push(result)
    grouped.set(parentId, list)
  }

  if (grouped.size === 0) return

  const token = ++masteryToken
  masterySyncing.value = true
  masteryError.value = ''
  dueSyncedParents.value = 0

  try {
    let synced = 0
    for (const [parentId, items] of grouped) {
      await updateQuestion(parentId, { mastery_status: masteryStatusForResults(items) })
      if (token !== masteryToken) return
      synced += 1
    }
    masterySynced.value = true
    dueSyncedParents.value = synced
  } catch (cause) {
    if (token !== masteryToken) return
    masteryError.value = normalizeApiError(cause).message
    masterySynced.value = false
  } finally {
    if (token === masteryToken) masterySyncing.value = false
  }
}

function recordAndAdvance(
  generatedQuestionId: number,
  userAnswer: string | null,
  isCorrect: boolean,
  durationSeconds: number,
): void {
  results.value = [
    ...results.value,
    {
      generated_question_id: generatedQuestionId,
      user_answer: userAnswer,
      is_correct: isCorrect,
      duration_seconds: durationSeconds,
    },
  ]

  if (currentIndex.value + 1 >= practiceQuestions.value.length) {
    finished.value = true
    stopTimer()
    if (dueMode.value) void syncDueMastery()
    else void syncMastery()
    return
  }

  currentIndex.value += 1
}

async function handleGrade(isCorrect: boolean, userAnswer: string | null): Promise<void> {
  const current = currentQuestion.value
  if (!current || submitting.value || finished.value) return

  submitting.value = true
  submitError.value = ''
  lastGrade.value = isCorrect
  lastUserAnswer.value = userAnswer

  const durationSeconds = readElapsedSeconds()

  try {
    await createPracticeRecord({
      generated_question_id: current.id,
      user_answer: userAnswer,
      is_correct: isCorrect,
      duration_seconds: durationSeconds,
    })
    recordAndAdvance(current.id, userAnswer, isCorrect, durationSeconds)
  } catch (cause) {
    const apiError = normalizeApiError(cause)
    if (apiError.code === 'PRACTICE_DUPLICATE') {
      recordAndAdvance(current.id, userAnswer, isCorrect, durationSeconds)
    } else {
      submitError.value = apiError.message
    }
  } finally {
    submitting.value = false
  }
}

function retrySubmit(): void {
  if (lastGrade.value === null || submitting.value) return
  void handleGrade(lastGrade.value, lastUserAnswer.value)
}

function restartPractice(): void {
  resetAttempt()
  window.scrollTo({ top: 0 })
}

function segmentClass(index: number): string {
  const result = results.value.at(index)
  if (result) return result.is_correct ? 'is-correct' : 'is-wrong'
  if (!finished.value && index === currentIndex.value) return 'is-current'
  return ''
}

function goQuestionList(): void {
  void router.push('/questions')
}

function goQuestionDetail(): void {
  const id = parentQuestionId.value
  if (id === null) {
    goQuestionList()
    return
  }
  void router.push(`/questions/${id}`)
}

function goStats(): void {
  void router.push('/stats')
}

function handleResultBack(): void {
  if (dueMode.value) leaveSession()
  else goQuestionDetail()
}

function leaveSession(): void {
  const wasDue = dueMode.value
  resetSession()

  if (route.path !== '/practice') {
    void router.push('/practice')
    return
  }

  window.scrollTo({ top: 0 })
  if (wasDue) {
    void loadPracticeStats('refresh')
    void loadDuePractice('refresh')
  }
}

function handleHubRefresh(): void {
  if (hubBusy.value || hubLoading.value) return
  void loadPracticeStats('refresh')
  void loadDuePractice('refresh')
}

watch(
  currentQuestion,
  (next) => {
    submitError.value = ''
    lastGrade.value = null
    lastUserAnswer.value = null

    if (next) startTimer()
    else stopTimer()
  },
  { immediate: true },
)

watch(rawQuestionId, () => void loadPractice(), { immediate: true })

watch(
  [question, dueMode, totalQuestions, hasQuestionParam],
  () => {
    if (dueMode.value) {
      setNavTrail([
        {
          key: 'due',
          label: '今日待复习',
          title: `今日待复习 · 本轮 ${totalQuestions.value} 道`,
          current: true,
        },
      ])
      return
    }

    if (question.value) {
      setNavTrail(
        buildQuestionTrailCrumbs(question.value, {
          questionTo: `/questions/${question.value.id}`,
        }),
      )
      return
    }

    if (!hasQuestionParam.value) clearNavTrail()
  },
  { immediate: true },
)

watchEffect(() => {
  if (!hasQuestionParam.value && !dueMode.value) {
    clearOrbStatus('practice')
    return
  }

  if (masteryError.value) {
    setOrbStatus('practice', {
      mode: 'error',
      label: '掌握状态未同步',
      description: '练习已记录，但原题掌握度同步失败，可在结果页重试。',
      progress: 100,
    })
    return
  }

  if (finished.value) {
    setOrbStatus('practice', {
      mode: 'success',
      label: '本轮练习完成',
      description: `共 ${results.value.length} 题 · 答对 ${correctCount.value} · 正确率 ${
        results.value.length > 0
          ? Math.round((correctCount.value / results.value.length) * 100)
          : 0
      }%`,
      progress: 100,
    })
    return
  }

  if (masterySyncing.value) {
    setOrbStatus('practice', {
      mode: 'thinking',
      label: '正在同步掌握状态',
      description: '把本轮自评结果写回原题的掌握度。',
      progress: null,
    })
    return
  }

  clearOrbStatus('practice')
})

onBeforeUnmount(() => {
  loadToken += 1
  dueToken += 1
  dueAnalysisToken += 1
  masteryToken += 1
  statsToken += 1
  stopTimer()
  clearOrbStatus('practice')
})
</script>

<template>
  <div class="page">
    <template v-if="!hasQuestionParam && !dueMode">
      <PracticeLaunchHero
        :due-total="dueTotal"
        :due-round-count="dueRoundCount"
        :due-items="dueItems"
        :due-loading="dueLoading"
        :due-error="Boolean(dueError)"
        :refreshing="hubBusy"
        @start="startDuePractice"
        @refresh="handleHubRefresh"
      />

      <div v-if="statsError" class="hub-alert" role="alert">
        <span>学习数据暂不可用：{{ statsError }}</span>
        <button
          class="btn btn--quiet btn--sm"
          type="button"
          @click="loadPracticeStats('refresh')"
        >
          重试
        </button>
      </div>

      <div class="hub-sections">
        <section class="block" aria-labelledby="practice-due-title">
          <SectionHead
            index="01"
            title="今日待复习"
            title-id="practice-due-title"
            :meta="
              dueLoading
                ? '整理中'
                : dueError
                  ? '暂不可用'
                  : `${dueTotal} 道 · 本轮 ${dueRoundCount} 道`
            "
            action-label="全部错题 →"
            action-to="/questions"
          />

          <div v-if="dueLoading" class="due-skeletons" aria-hidden="true">
            <span v-for="index in SESSION_LIMIT" :key="index" class="due-skeleton-row" />
          </div>

          <div v-else-if="dueError" class="due-empty" role="alert">
            <span>待复习队列加载失败：{{ dueError }}</span>
            <button
              class="btn btn--quiet btn--sm"
              type="button"
              @click="loadDuePractice('initial')"
            >
              重试
            </button>
          </div>

          <template v-else-if="duePreview.length">
            <ol class="due-cards">
              <li v-for="(item, index) in duePreview" :key="item.generated_question.id">
                <DueReviewRow :item="item" :index="index" />
              </li>
            </ol>
            <div class="due-actions">
              <button
                class="btn btn--outline btn--sm"
                type="button"
                @click="startDuePractice"
              >
                开始本轮 · {{ dueRoundCount }} 题
              </button>
            </div>
          </template>

          <div v-else class="due-empty">
            <span>今天没有待复习题目。可以先从错题本挑一道，练完会重新进入队列。</span>
            <RouterLink class="btn btn--quiet btn--sm" to="/questions">
              去错题本
            </RouterLink>
          </div>
        </section>

        <section class="block" aria-labelledby="practice-overview-title">
            <SectionHead
              index="02"
              title="练习概览"
              title-id="practice-overview-title"
              meta="近 7 天"
            />
            <div class="paper overview-card">
              <template v-if="stats">
                <div class="overview-card__chart">
                  <HomePulseChart :points="trendPoints" />
                </div>
                <div class="overview-card__body">
                  <p class="overview-card__lead">
                    <b>{{ week.practiceCount }}</b> 次练习
                    <span aria-hidden="true">·</span>
                    正确率 {{ weekAccuracyText }}
                  </p>
                  <p v-if="topWeak" class="overview-card__weak">
                    优先复习 <b>{{ topWeak.name }}</b> · 错 {{ topWeak.wrong_count }} 次
                  </p>
                  <p v-else class="overview-card__weak">完成练习后，这里会给出优先复习的知识点。</p>
                  <RouterLink class="overview-card__link" to="/stats">
                    查看完整统计 →
                  </RouterLink>
                </div>
              </template>

              <div v-else-if="statsLoading" class="overview-skeleton" aria-hidden="true">
                <span class="sk sk--bars" />
                <span class="sk sk--line" />
                <span class="sk sk--line sk--line--short" />
              </div>

              <div v-else class="overview-state">
                <p>练习数据暂不可用。</p>
                <button
                  class="btn btn--quiet btn--sm"
                  type="button"
                  @click="loadPracticeStats('initial')"
                >
                  重新读取
                </button>
              </div>
            </div>
          </section>
      </div>
    </template>

    <template v-else>
      <LoadingSkeleton v-if="loading" variant="detail" label="正在加载练习题" />

      <template v-else>
        <section class="session-desk" aria-labelledby="practice-session-title">
          <div class="session-desk__top">
            <button class="session-back" type="button" @click="leaveSession">
              <span aria-hidden="true">←</span>
              练习中心
            </button>
            <p class="session-kicker">
              <span>{{ sessionSubject }}</span>
              <span class="session-kicker__sep" aria-hidden="true">·</span>
              <span class="session-kicker__en">
                {{ dueMode ? 'Due Review' : 'Focus Practice' }}
              </span>
            </p>
            <div v-if="!finished && currentQuestion" class="session-meta">
              <span class="session-meta__progress">
                第 {{ currentIndex + 1 }} / {{ totalQuestions }} 题
              </span>
              <span class="session-meta__timer" role="timer" aria-label="本题已用时">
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
                  <circle cx="12" cy="12" r="8.5" />
                  <path d="M12 7.5V12l3 1.8" />
                </svg>
                {{ elapsedLabel }}
              </span>
            </div>
            <StatusChip
              v-else-if="finished"
              :label="`本轮 ${results.length} 题已完成`"
              tone="success"
              mark="check"
            />
          </div>

          <div class="session-desk__identity">
            <h1 id="practice-session-title">{{ sessionTitle }}</h1>
            <p>{{ sessionDescription }}</p>
          </div>

          <div class="session-rail" aria-hidden="true">
            <span
              v-for="(item, index) in practiceQuestions"
              :key="item.id"
              class="session-rail__seg"
              :class="segmentClass(index)"
            />
          </div>
          <p v-if="results.length > 0" class="session-caption" aria-live="polite">
            已答 {{ results.length }} 题 · 答对 {{ correctCount }} · 待复习 {{ wrongCount }}
          </p>
        </section>

        <div class="practice-stage">
          <EmptyState
            v-if="notFound"
            title="错题不存在或已删除"
            description="这道错题可能已被删除，或链接中的编号不正确。"
            action-label="返回错题本"
            @action="goQuestionList"
          />

          <ErrorState
            v-else-if="errorMessage"
            title="练习题加载失败"
            :message="errorMessage"
            :code="errorCode"
            @retry="loadPractice"
          />

          <EmptyState
            v-else-if="practiceQuestions.length === 0"
            title="还没有可练习的相似题"
            description="先为这道错题生成相似题，完成后就能在这里逐题练习。"
            action-label="返回错题详情"
            @action="goQuestionDetail"
          />

          <PracticeResultPanel
            v-else-if="finished"
            :results="results"
            :questions="practiceQuestions"
            :mastery-status="masteryStatus"
            :mastery-syncing="masterySyncing"
            :mastery-error="masteryError"
            :mastery-synced="masterySynced"
            :mixed="dueMode"
            :synced-parents="dueSyncedParents"
            :back-label="dueMode ? '返回练习中心' : '返回错题详情'"
            @restart="restartPractice"
            @back="handleResultBack"
            @stats="goStats"
            @retry-sync="retryMasterySync"
          />

          <div v-else-if="currentQuestion" class="question-shell">
            <Transition name="question-swap" mode="out-in">
              <PracticeQuestionCard
                :key="currentQuestion.id"
                :question="currentQuestion"
                :analysis="currentAnalysis"
                :index="currentIndex"
                :total="totalQuestions"
                :submitting="submitting"
                :submit-error="submitError"
                @grade="handleGrade"
                @retry="retrySubmit"
              />
            </Transition>
          </div>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.hub-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-4);
  border: 1px solid var(--color-warning-border);
  border-radius: var(--radius-md);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.hub-sections {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.block {
  min-width: 0;
}

.due-cards {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.due-skeletons {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.due-skeleton-row {
  display: block;
  height: 92px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: linear-gradient(90deg, #f7f8fa 25%, #eef0f4 37%, #f7f8fa 63%);
  background-size: 400% 100%;
  animation: practice-shimmer 1.3s ease infinite;
}

@keyframes practice-shimmer {
  0% {
    background-position: 100% 50%;
  }

  100% {
    background-position: 0 50%;
  }
}

.due-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: var(--space-2);
  padding-top: 10px;
}

.due-empty {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-2);
  padding: 22px 20px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.overview-card {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(250px, 0.65fr);
  align-items: stretch;
  gap: 24px;
  padding: var(--space-5) var(--space-6);
}

.overview-card__chart {
  min-width: 0;
}

.overview-card__body {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 5px;
  min-width: 0;
  padding-left: 24px;
  border-left: 1px solid var(--color-border);
}

.overview-card__lead {
  color: var(--color-text-2);
  font-size: 13px;
  line-height: 20px;
}

.overview-card__lead b {
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 15px;
  font-weight: 650;
}

.overview-card__lead span {
  margin: 0 4px;
  color: var(--color-border-strong);
}

.overview-card__weak {
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
  text-wrap: pretty;
}

.overview-card__weak b {
  color: var(--color-text-1);
  font-weight: 600;
}

.overview-card__link {
  margin-top: 4px;
  color: var(--color-primary-active);
  font-size: 12px;
  line-height: 20px;
  font-weight: 500;
  text-align: left;
}

.overview-skeleton {
  grid-column: 1 / -1;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sk {
  display: block;
  border-radius: 3px;
  background: linear-gradient(90deg, #f2f3f5 25%, #e7eaee 37%, #f2f3f5 63%);
  background-size: 400% 100%;
  animation: practice-shimmer 1.3s ease infinite;
}

.sk--bars {
  height: 88px;
}

.sk--line {
  height: 12px;
}

.sk--line--short {
  width: 68%;
}

.overview-state {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-2);
  min-height: 128px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.session-desk {
  padding: 18px 24px 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  animation: calm-rise-in 0.3s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.session-desk__top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 14px;
}

.session-back {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 20px;
  transition: color 0.15s ease;
}

.session-back:hover {
  color: var(--color-text-1);
}

.session-kicker {
  display: flex;
  align-items: baseline;
  gap: 6px;
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 18px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.session-kicker__sep {
  color: var(--color-border-strong);
  font-weight: 400;
}

.session-kicker__en {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.session-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-left: auto;
}

.session-meta__progress,
.session-meta__timer {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 0 9px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface-subtle);
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 1;
  font-weight: 600;
}

.session-meta__timer {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.session-meta__timer .icon {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--color-text-3);
}

.session-desk__identity {
  padding-top: 8px;
}

.session-desk__identity h1 {
  margin: 0;
  color: var(--color-text-1);
  font-size: 30px;
  line-height: 38px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.session-desk__identity p {
  max-width: 720px;
  margin-top: 3px;
  color: var(--color-text-2);
  font-size: 14px;
  line-height: 22px;
  text-wrap: pretty;
}

.session-rail {
  display: flex;
  gap: 4px;
  margin-top: 14px;
}

.session-rail__seg {
  flex: 1 1 0;
  height: 4px;
  border-radius: 999px;
  background: var(--color-page-deep);
  transition: background-color 0.15s ease;
  transform-origin: center;
}

.session-rail__seg.is-correct,
.session-rail__seg.is-wrong {
  animation: rail-pop 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
}

@keyframes rail-pop {
  0% {
    transform: scaleY(0.5);
  }

  55% {
    transform: scaleY(1.5);
  }

  100% {
    transform: scaleY(1);
  }
}

.session-rail__seg.is-current {
  background: var(--color-primary);
  opacity: 0.55;
}

.session-rail__seg.is-correct {
  background: var(--color-success);
}

.session-rail__seg.is-wrong {
  background: var(--color-danger);
}

.session-caption {
  margin-top: 8px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.practice-stage {
  width: 100%;
  max-width: 820px;
  margin: 0 auto;
  min-width: 0;
}

.question-shell {
  animation: calm-fade-in 0.24s ease both;
}

.question-swap-enter-active {
  transition:
    opacity 0.22s ease,
    transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}

.question-swap-leave-active {
  transition:
    opacity 0.12s ease,
    transform 0.12s ease;
}

.question-swap-enter-from {
  opacity: 0;
  transform: translateY(10px);
}

.question-swap-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

@media (max-width: 1023px) {
  .overview-card {
    grid-template-columns: minmax(0, 1fr);
  }

  .overview-card__body {
    padding-top: 14px;
    padding-left: 0;
    border-top: 1px solid var(--color-border);
    border-left: 0;
  }
}

@media (max-width: 767px) {
  .page {
    gap: var(--space-3);
  }

  .hub-sections {
    gap: var(--space-3);
  }

  .due-actions .btn {
    width: 100%;
  }

  .overview-card {
    gap: 16px;
    padding: var(--space-4);
  }

  .session-desk {
    padding: 14px 16px 14px;
  }

  .session-desk__identity h1 {
    font-size: 24px;
    line-height: 32px;
  }

  .session-kicker {
    width: 100%;
  }

  .session-meta {
    width: 100%;
    margin-left: 0;
  }

  .session-meta__progress,
  .session-meta__timer {
    flex: 1 1 auto;
    justify-content: center;
  }

  .practice-stage {
    max-width: none;
  }
}
</style>
