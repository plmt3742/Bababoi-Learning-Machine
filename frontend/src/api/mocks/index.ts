import MockAdapter from 'axios-mock-adapter'
import type { AxiosRequestConfig } from 'axios'
import apiClient from '../client'
import type {
  AiProvider,
  AiSettings,
  Analysis,
  AuthResponse,
  ChangePasswordPayload,
  Difficulty,
  Draft,
  DraftSavePayload,
  GenerateTaskRef,
  GeneratedQuestion,
  GenerationTargetIndex,
  ImageExtractionResult,
  ImageUploadResult,
  LoginPayload,
  MasteryStatus,
  PasswordResetSubmitPayload,
  PreferenceSettings,
  PracticeRecord,
  PracticeRecordCreate,
  PracticeDueItem,
  PracticeDueResponse,
  Question,
  QuestionBlank,
  QuestionCreate,
  QuestionDetail,
  QuestionListItem,
  QuestionOption,
  QuestionTag,
  QuestionType,
  RegisterPayload,
  StatsOverview,
  StatsTrendPoint,
  StatsWeakKnowledgePoint,
  Task,
  TaskStatus,
  User,
} from '../types'
import { createMockState, makeExcerpt } from './data'
import type { MockState, MockUser } from './data'
import { MAX_PASSWORD_BYTES, MIN_PASSWORD_LENGTH, utf8ByteLength } from '../../utils/password'
import { resolveDueReason } from '../../utils/practice'

const LATENCY_MS = 320
const QUESTION_TYPES: QuestionType[] = ['choice', 'blank', 'solve']
const TASK_STATUSES: TaskStatus[] = ['queued', 'running', 'done', 'failed', 'canceled']
const TREND_DAY_COUNT = 7
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000
const WEAK_POINT_LIMIT = 5
const DEFAULT_AI_MODEL = 'deepseek-flash'
const MIN_API_KEY_LENGTH = 8

let mockImageSequence = 1
const mockSubjectDirectory = new Set<string>()

const SEGMENT_INDEXES: GenerationTargetIndex[] = [1, 2, 3]
const SEGMENT_DIFFICULTIES: Record<GenerationTargetIndex, Difficulty> = {
  1: 'easy',
  2: 'medium',
  3: 'hard',
}
const MOCK_FAILING_SEGMENT: GenerationTargetIndex = 2
const MOCK_FAILING_QUESTION_ID = 104

const CANCEL_BLOCKED_MESSAGES: Record<Exclude<TaskStatus, 'queued'>, string> = {
  running: '任务已开始执行，无法取消',
  done: '任务已完成，无法取消',
  failed: '任务已失败，无法取消',
  canceled: '任务已取消，无需重复操作',
}

const genericAnalysis: Analysis = {
  topic_type: '待整理',
  difficulty: 'medium',
  knowledge_points: ['基础概念'],
  error_reasons: ['等待 AI 分析真实错误原因'],
  solution_summary: '此处为 Mock 数据；接入真实后端后会返回结构化分析。',
}

function buildMockAnalysis(question: Question): {
  subject: string
  question_type: QuestionType
  analysis: Analysis
  answer: string
  explanation: string
} {
  if (/单调|极值|f\(x\)/.test(question.content_md)) {
    return {
      subject: '高等数学',
      question_type: 'solve',
      analysis: {
        topic_type: '导数与极值',
        difficulty: 'medium',
        knowledge_points: ['导数', '极值', '单调性'],
        error_reasons: ['求导后没有判断两侧符号', '极值点与最值点混淆'],
        solution_summary: '先求导，再解驻点，最后用导数符号判断单调区间与极值。',
      },
      answer: String.raw`单调递增区间 $(1,+\infty)$，单调递减区间 $(-\infty,1)$；极小值 $f(1)=-4$。`,
      explanation: String.raw`$f'(x)=2x-2$。令 $f'(x)=0$ 得 $x=1$；$x<1$ 时 $f'(x)<0$，$x>1$ 时 $f'(x)>0$，所以 $x=1$ 处取极小值 $f(1)=-4$。`,
    }
  }

  return {
    subject: '高等数学',
    question_type: 'solve',
    analysis: genericAnalysis,
    answer: '这是一道待整理的错题，答案由 AI 分析任务补充。',
    explanation: '这是一段 Mock 解析；接入真实后端后会返回完整的推导过程。',
  }
}

interface GeneratedTemplate {
  content_md: string
  answer_md: string
  explanation_md: string
  question_type: QuestionType
  difficulty: Difficulty
  options?: QuestionOption[]
  blanks?: QuestionBlank[]
}

interface MockAiConfig {
  provider: AiProvider
  base_url: string | null
  model: string
  api_key: string
  updated_at: string
}

const GENERATED_QUIZ_TEMPLATES: Record<number, GeneratedTemplate[]> = {
  101: [
    {
      content_md: String.raw`求函数 $f(x)=x^3-6x^2+9x$ 的极值。`,
      answer_md: String.raw`极大值 $f(1)=4$，极小值 $f(3)=0$。`,
      explanation_md: String.raw`$f'(x)=3x^2-12x+9=3(x-1)(x-3)$。由 $f'(x)$ 的符号变化可得 $x=1$ 为极大值点，$x=3$ 为极小值点。`,
      question_type: 'solve',
      difficulty: 'medium',
    },
    {
      content_md: String.raw`求函数 $f(x)=2x^3-3x^2-12x+5$ 的极值。`,
      answer_md: String.raw`极大值 $f(-1)=12$，极小值 $f(2)=-15$。`,
      explanation_md: String.raw`$f'(x)=6x^2-6x-12=6(x+1)(x-2)$，在 $x=-1$ 与 $x=2$ 两侧判断导数符号即可。`,
      question_type: 'solve',
      difficulty: 'medium',
    },
    {
      content_md: String.raw`求函数 $f(x)=x^4-2x^2+1$ 的极值。`,
      answer_md: String.raw`极大值 $f(0)=1$，极小值 $f(\pm 1)=0$。`,
      explanation_md: String.raw`$f'(x)=4x(x-1)(x+1)$，用符号表判断 $x=-1,0,1$ 三处的极值类型。`,
      question_type: 'solve',
      difficulty: 'hard',
    },
  ],
  102: [
    {
      content_md: String.raw`设 $A=\begin{pmatrix}2&1\\1&2\end{pmatrix}$，求 $A$ 的特征值与特征向量。`,
      answer_md: String.raw`特征值为 $3$ 与 $1$；对应特征向量分别为 $(1,1)^T$ 与 $(1,-1)^T$。`,
      explanation_md: String.raw`由 $|A-\lambda I|=(2-\lambda)^2-1=0$ 得 $\lambda=3$ 或 $\lambda=1$，再分别解 $(A-\lambda I)x=0$。`,
      question_type: 'solve',
      difficulty: 'medium',
    },
    {
      content_md: String.raw`设 $A=\begin{pmatrix}1&2\\0&3\end{pmatrix}$，求 $A$ 的特征值，并判断 $A$ 是否可对角化。`,
      answer_md: String.raw`特征值为 $1$ 与 $3$，两个特征值互异，因此 $A$ 可对角化。`,
      explanation_md: String.raw`上三角矩阵的特征值为主对角线元素；两个互异特征值对应线性无关的特征向量。`,
      question_type: 'solve',
      difficulty: 'medium',
    },
    {
      content_md: String.raw`已知三阶矩阵 $A$ 的特征值为 $1,2,3$，求 $\det(A)$ 与 $\operatorname{tr}(A)$。`,
      answer_md: String.raw`$\det(A)=6$，$\operatorname{tr}(A)=6$。`,
      explanation_md: String.raw`行列式等于特征值之积，迹等于特征值之和。`,
      question_type: 'solve',
      difficulty: 'easy',
    },
  ],
  103: [
    {
      content_md: String.raw`设 $P(A)=0.5$，$P(B\mid A)=0.6$，则 $P(AB)=$（ ）。`,
      answer_md: 'A',
      explanation_md: String.raw`由乘法公式 $P(AB)=P(A)P(B\mid A)=0.5\times 0.6=0.3$。`,
      question_type: 'choice',
      difficulty: 'easy',
      options: [
        { label: 'A', content_md: '$0.3$' },
        { label: 'B', content_md: '$0.5$' },
        { label: 'C', content_md: '$0.8$' },
        { label: 'D', content_md: '$1.1$' },
      ],
    },
    {
      content_md: String.raw`设 $P(A)=0.4$，$P(B)=0.5$，且 $A,B$ 相互独立，则 $P(AB)=$（ ）。`,
      answer_md: 'B',
      explanation_md: String.raw`独立事件满足 $P(AB)=P(A)P(B)=0.4\times 0.5=0.2$。`,
      question_type: 'choice',
      difficulty: 'easy',
      options: [
        { label: 'A', content_md: '$0.1$' },
        { label: 'B', content_md: '$0.2$' },
        { label: 'C', content_md: '$0.45$' },
        { label: 'D', content_md: '$0.9$' },
      ],
    },
    {
      content_md: String.raw`设 $P(A)=0.7$，$P(B\mid A)=0.4$，则 $P(AB)=$（ ）。`,
      answer_md: 'A',
      explanation_md: String.raw`由乘法公式 $P(AB)=P(A)P(B\mid A)=0.7\times 0.4=0.28$。`,
      question_type: 'choice',
      difficulty: 'medium',
      options: [
        { label: 'A', content_md: '$0.28$' },
        { label: 'B', content_md: '$0.35$' },
        { label: 'C', content_md: '$0.4$' },
        { label: 'D', content_md: '$0.7$' },
      ],
    },
  ],
  104: [
    {
      content_md: String.raw`一飞轮以角速度 $\omega_0=20\ \mathrm{rad/s}$ 转动，经 $t=4\ \mathrm{s}$ 匀减速停止，则角加速度大小为 ___ $\mathrm{rad/s^2}$。`,
      answer_md: '$5$',
      explanation_md: String.raw`由 $\omega=\omega_0+\alpha t$ 且末角速度为 $0$，得 $\alpha=-5\ \mathrm{rad/s^2}$，大小为 $5\ \mathrm{rad/s^2}$。`,
      question_type: 'blank',
      difficulty: 'easy',
      blanks: [{ index: 1, answer_md: '$5$' }],
    },
    {
      content_md: String.raw`一圆盘从静止开始以角加速度 $\alpha=2\ \mathrm{rad/s^2}$ 匀加速转动，则 $t=3\ \mathrm{s}$ 时的角速度为 ___ $\mathrm{rad/s}$。`,
      answer_md: '$6$',
      explanation_md: String.raw`由 $\omega=\omega_0+\alpha t=0+2\times 3=6\ \mathrm{rad/s}$。`,
      question_type: 'blank',
      difficulty: 'easy',
      blanks: [{ index: 1, answer_md: '$6$' }],
    },
    {
      content_md: String.raw`一飞轮转速在 $5\ \mathrm{s}$ 内由 $300\ \mathrm{r/min}$ 均匀降到 $120\ \mathrm{r/min}$，则角加速度大小为 ___ $\mathrm{rad/s^2}$。`,
      answer_md: String.raw`$1.2\pi$`,
      explanation_md: String.raw`$300\ \mathrm{r/min}=10\pi\ \mathrm{rad/s}$，$120\ \mathrm{r/min}=4\pi\ \mathrm{rad/s}$，故 $|\alpha|=|4\pi-10\pi|/5=1.2\pi\ \mathrm{rad/s^2}$。`,
      question_type: 'blank',
      difficulty: 'medium',
      blanks: [{ index: 1, answer_md: String.raw`$1.2\pi$` }],
    },
  ],
}

let adapter: MockAdapter | null = null

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function nowIso(): string {
  return new Date().toISOString()
}

function mockRequestId(): string {
  return `req_mock_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function apiError(status: number, code: string, message: string): [number, unknown] {
  return [status, { detail: { code, message, request_id: mockRequestId() } }]
}

function unauthorized(): [number, unknown] {
  return apiError(401, 'AUTH_TOKEN_EXPIRED', '登录已过期，请重新登录')
}

function readBody<T>(config: AxiosRequestConfig): T | null {
  if (typeof config.data === 'string') {
    try {
      const parsed: unknown = JSON.parse(config.data)
      return isRecord(parsed) ? (parsed as T) : null
    } catch {
      return null
    }
  }

  if (isRecord(config.data)) return config.data as T
  return null
}

function readQuery(config: AxiosRequestConfig, key: string): string | null {
  const params: unknown = config.params
  if (!isRecord(params)) return null

  const value = params[key]
  if (typeof value === 'string' && value.length > 0) return value
  if (typeof value === 'number') return String(value)
  return null
}

function readPositiveInt(config: AxiosRequestConfig, key: string, fallback: number): number {
  const raw = readQuery(config, key)
  if (raw === null) return fallback

  const value = Number.parseInt(raw, 10)
  return Number.isFinite(value) && value > 0 ? value : fallback
}

function readUploadFile(config: AxiosRequestConfig): File | null {
  const data: unknown = config.data
  if (typeof FormData === 'undefined' || !(data instanceof FormData)) return null

  const file = data.get('file')
  return typeof File !== 'undefined' && file instanceof File ? file : null
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function readImageSize(file: File): Promise<{ width: number; height: number }> {
  try {
    const bitmap = await createImageBitmap(file)
    const size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
    if (size.width > 0 && size.height > 0) return size
  } catch {
    return { width: 1600, height: 1200 }
  }

  return { width: 1600, height: 1200 }
}

function mockImageExtension(file: File): string {
  const extension = file.name.split('.').pop()?.toLowerCase()
  if (extension === 'png' || extension === 'webp' || extension === 'jpg') return extension
  return 'jpg'
}

function createMockImageUrl(file: File): string {
  try {
    return URL.createObjectURL(file)
  } catch {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200">' +
      '<rect width="100%" height="100%" fill="#f3f4f6"/>' +
      '<text x="800" y="600" text-anchor="middle" font-size="48" fill="#5f6775">Mock image</text>' +
      '</svg>'
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  }
}

function issueToken(user: MockUser): string {
  return `mock-token-${user.id}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function toPublicUser(user: MockUser): User {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    created_at: user.created_at,
    role: user.role,
    must_change_password: user.must_change_password,
    temp_password_expires_at: user.temp_password_expires_at ?? null,
  }
}

function authResponse(user: MockUser): AuthResponse {
  return {
    access_token: issueToken(user),
    token_type: 'bearer',
    user: toPublicUser(user),
    must_change_password: user.must_change_password,
  }
}

function maskApiKey(raw: string): string {
  const key = raw.trim()
  const prefix = key.startsWith('sk-') ? 'sk-' : ''
  return `${prefix}****${key.slice(-4)}`
}

function toAiSettings(config: MockAiConfig | undefined): AiSettings {
  if (!config) {
    return {
      configured: false,
      provider: 'deepseek',
      base_url: null,
      model: DEFAULT_AI_MODEL,
      api_key_masked: null,
      updated_at: null,
    }
  }

  return {
    configured: true,
    provider: config.provider,
    base_url: config.base_url,
    model: config.model,
    api_key_masked: maskApiKey(config.api_key),
    updated_at: config.updated_at,
  }
}

function isAiProvider(value: unknown): value is AiProvider {
  return value === 'deepseek' || value === 'openai_compatible'
}

function defaultPreferences(): PreferenceSettings {
  return { enforce_same_question_type: true, updated_at: null }
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

function authorizedUser(config: AxiosRequestConfig, state: MockState): MockUser | null {
  const headers: unknown = config.headers
  if (!isRecord(headers)) return null

  const getHeader = headers.get
  const raw: unknown =
    typeof getHeader === 'function'
      ? getHeader.call(headers, 'Authorization')
      : (headers.Authorization ?? headers.authorization)

  const header = Array.isArray(raw) ? raw[0] : raw
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return null

  const match = /^mock-token-(\d+)-[a-z0-9]+$/i.exec(header.slice('Bearer '.length))
  if (!match) return null

  const userId = Number.parseInt(match[1], 10)
  return state.users.find((user) => user.id === userId) ?? null
}

function ensureTags(state: MockState, names: string[]): QuestionTag[] {
  const result: QuestionTag[] = []

  for (const rawName of names) {
    const name = rawName.trim()
    if (!name) continue

    let tag = state.tags.find((item) => item.name === name)
    if (!tag) {
      tag = { id: state.nextTagId, name, type: 'knowledge_point' }
      state.nextTagId += 1
      state.tags.push(tag)
    }

    if (!result.some((item) => item.id === tag.id)) result.push(tag)
  }

  return result
}

function toListItem(question: Question): QuestionListItem {
  return {
    id: question.id,
    subject: question.subject,
    question_type: question.question_type,
    excerpt: makeExcerpt(question.content_md),
    mastery_status: question.mastery_status,
    tags: question.tags,
    created_at: question.created_at,
  }
}

function buildDetail(
  question: Question,
  state: MockState,
  includeGenerated: boolean,
): QuestionDetail {
  return {
    ...question,
    tasks: state.tasks.filter((task) => task.question_id === question.id),
    generated_questions: includeGenerated
      ? state.generatedQuestions
          .filter((item) => item.parent_question_id === question.id)
          .map((item) => withPracticeStats(item, state))
      : [],
  }
}

function withPracticeStats(item: GeneratedQuestion, state: MockState): GeneratedQuestion {
  const records = state.practiceRecords.filter((record) => record.generated_question_id === item.id)
  const lastPracticedAt = records.length
    ? ([...records].sort((a, b) => a.created_at.localeCompare(b.created_at)).at(-1)?.created_at ??
      null)
    : null

  return {
    ...item,
    practice_count: records.length,
    correct_count: records.filter((record) => record.is_correct).length,
    last_practiced_at: lastPracticedAt,
  }
}

function shanghaiDayKey(value: string | number): string | null {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? null
    : new Date(date.getTime() + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10)
}

function buildWeakKnowledgePoints(state: MockState): StatsWeakKnowledgePoint[] {
  const generatedById = new Map(state.generatedQuestions.map((item) => [item.id, item]))
  const questionById = new Map(state.questions.map((item) => [item.id, item]))
  const aggregate = new Map<
    string,
    { wrongCount: number; totalCount: number; correctCount: number }
  >()

  for (const record of state.practiceRecords) {
    const generated = generatedById.get(record.generated_question_id)
    const parent = generated ? questionById.get(generated.parent_question_id) : undefined
    if (!parent) continue

    for (const tag of parent.tags) {
      const bucket = aggregate.get(tag.name) ?? {
        wrongCount: 0,
        totalCount: 0,
        correctCount: 0,
      }
      bucket.totalCount += 1
      if (record.is_correct) bucket.correctCount += 1
      else bucket.wrongCount += 1
      aggregate.set(tag.name, bucket)
    }
  }

  return [...aggregate.entries()]
    .map(([name, bucket]) => ({
      name,
      wrong_count: bucket.wrongCount,
      total_count: bucket.totalCount,
      accuracy:
        bucket.totalCount > 0
          ? Math.round((bucket.correctCount / bucket.totalCount) * 1000) / 1000
          : 0,
    }))
    .filter((point) => point.total_count > 0)
    .sort(
      (left, right) =>
        right.wrong_count - left.wrong_count ||
        left.accuracy - right.accuracy ||
        right.total_count - left.total_count ||
        left.name.localeCompare(right.name),
    )
    .slice(0, WEAK_POINT_LIMIT)
}

function buildRecentTrend(records: PracticeRecord[]): StatsTrendPoint[] {
  const buckets = new Map<string, { practiceCount: number; correctCount: number }>()

  for (const record of records) {
    const dayKey = shanghaiDayKey(record.created_at)
    if (!dayKey) continue

    const bucket = buckets.get(dayKey) ?? { practiceCount: 0, correctCount: 0 }
    bucket.practiceCount += 1
    if (record.is_correct) bucket.correctCount += 1
    buckets.set(dayKey, bucket)
  }

  const today = shanghaiDayKey(Date.now())
  if (!today) return []
  const start = new Date(Date.parse(`${today}T00:00:00Z`) - (TREND_DAY_COUNT - 1) * 86_400_000)
    .toISOString()
    .slice(0, 10)

  return [...buckets.entries()]
    .filter(([day]) => day >= start && day <= today)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, bucket]) => ({
      date,
      practice_count: bucket.practiceCount,
      correct_count: bucket.correctCount,
    }))
}

function latestStateTimestamp(state: MockState): string {
  let latest = ''

  const consider = (value: string | null): void => {
    if (value && value > latest) latest = value
  }

  for (const question of state.questions) consider(question.updated_at)
  for (const generated of state.generatedQuestions) consider(generated.created_at)
  for (const record of state.practiceRecords) consider(record.created_at)
  for (const task of state.tasks) {
    consider(task.finished_at)
    consider(task.created_at)
  }

  return latest || nowIso()
}

function buildStatsOverview(state: MockState): StatsOverview {
  const totalPracticeRecords = state.practiceRecords.length
  const correctPracticeRecords = state.practiceRecords.filter((record) => record.is_correct).length
  const totalDuration = state.practiceRecords.reduce(
    (sum, record) => sum + Math.max(0, record.duration_seconds),
    0,
  )
  const activeParentIds = new Set(state.questions.map((question) => question.id))
  const countByMastery = (status: MasteryStatus): number =>
    state.questions.filter((question) => question.mastery_status === status).length

  return {
    total_questions: state.questions.length,
    total_generated_questions: state.generatedQuestions.filter((item) =>
      activeParentIds.has(item.parent_question_id),
    ).length,
    total_practice_records: totalPracticeRecords,
    accuracy:
      totalPracticeRecords > 0
        ? Math.round((correctPracticeRecords / totalPracticeRecords) * 1000) / 1000
        : 0,
    mastered_count: countByMastery('mastered'),
    reviewing_count: countByMastery('reviewing'),
    unmastered_count: countByMastery('unmastered'),
    weak_knowledge_points: buildWeakKnowledgePoints(state),
    recent_trend: buildRecentTrend(state.practiceRecords),
    updated_at: latestStateTimestamp(state),
    total_duration_seconds: totalDuration,
    average_duration_seconds:
      totalPracticeRecords > 0 ? Math.round(totalDuration / totalPracticeRecords) : 0,
  }
}

function isQuestionType(value: unknown): value is QuestionType {
  return typeof value === 'string' && QUESTION_TYPES.some((type) => type === value)
}

function isMasteryStatus(value: unknown): value is MasteryStatus {
  return value === 'unmastered' || value === 'reviewing' || value === 'mastered'
}

function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && TASK_STATUSES.some((status) => status === value)
}

function isDifficulty(value: unknown): value is Difficulty {
  return value === 'easy' || value === 'medium' || value === 'hard'
}

function isSegmentIndex(value: unknown): value is GenerationTargetIndex {
  return value === 1 || value === 2 || value === 3
}

function toAnalysis(value: unknown): Analysis | null {
  if (
    !isRecord(value) ||
    typeof value.topic_type !== 'string' ||
    typeof value.difficulty !== 'string' ||
    !Array.isArray(value.knowledge_points) ||
    !Array.isArray(value.error_reasons) ||
    typeof value.solution_summary !== 'string'
  ) {
    return null
  }

  const difficulty = value.difficulty
  if (difficulty !== 'easy' && difficulty !== 'medium' && difficulty !== 'hard') return null

  return {
    topic_type: value.topic_type,
    difficulty,
    knowledge_points: value.knowledge_points.filter(
      (item): item is string => typeof item === 'string',
    ),
    error_reasons: value.error_reasons.filter((item): item is string => typeof item === 'string'),
    solution_summary: value.solution_summary,
  }
}

function buildFallbackTemplates(question: Question): GeneratedTemplate[] {
  const label = question.subject
  const excerpt = makeExcerpt(question.content_md, 36)
  const fallbackOptions: QuestionOption[] = [
    { label: 'A', content_md: '选项 A' },
    { label: 'B', content_md: '选项 B' },
    { label: 'C', content_md: '选项 C' },
    { label: 'D', content_md: '选项 D' },
  ]

  const build = (index: number): GeneratedTemplate => {
    const content = `基于「${label}」的同类变式 ${index}：参考「${excerpt}」的结构完成练习，并写出关键步骤。`

    if (question.question_type === 'choice') {
      return {
        content_md: `${content}（ ）`,
        answer_md: 'A',
        explanation_md: 'Mock 生成题；接入真实后端后会返回完整解析。',
        question_type: 'choice',
        difficulty: 'medium',
        options: fallbackOptions,
      }
    }

    if (question.question_type === 'blank') {
      return {
        content_md: `${content} 答案：___`,
        answer_md: '请参考原题解析',
        explanation_md: 'Mock 生成题；接入真实后端后会返回完整解析。',
        question_type: 'blank',
        difficulty: 'medium',
        blanks: [{ index: 1, answer_md: '请参考原题解析' }],
      }
    }

    return {
      content_md: content,
      answer_md: '请参考原题解析',
      explanation_md: 'Mock 生成题；接入真实后端后会返回完整解析。',
      question_type: 'solve',
      difficulty: 'medium',
    }
  }

  return [build(1), build(2), build(3)]
}

function generatedTemplatesFor(question: Question): GeneratedTemplate[] {
  return GENERATED_QUIZ_TEMPLATES[question.id] ?? buildFallbackTemplates(question)
}

function materializeGeneratedQuestions(state: MockState, question: Question): void {
  const templates = generatedTemplatesFor(question)
  const createdAt = nowIso()

  state.generatedQuestions = state.generatedQuestions.filter(
    (item) => item.parent_question_id !== question.id,
  )

  for (const template of templates.slice(0, 3)) {
    state.generatedQuestions.push({
      id: state.nextGeneratedId,
      parent_question_id: question.id,
      content_md: template.content_md,
      answer_md: template.answer_md,
      explanation_md: template.explanation_md,
      question_type: template.question_type,
      options: template.options ?? null,
      blanks: template.blanks ?? null,
      difficulty: template.difficulty,
      target_index: null,
      model: 'deepseek-flash',
      prompt_version: 'generate_v1',
      validation_status: 'valid',
      created_at: createdAt,
    })
    state.nextGeneratedId += 1
  }
}

function materializeSegmentQuestion(state: MockState, question: Question, task: Task): void {
  const targetIndex = task.target_index
  if (!isSegmentIndex(targetIndex)) return

  const templates = generatedTemplatesFor(question)
  const template = templates[targetIndex - 1] ?? templates[0]
  if (!template) return

  state.generatedQuestions = state.generatedQuestions.filter(
    (item) => !(item.parent_question_id === question.id && item.target_index === targetIndex),
  )
  state.generatedQuestions.push({
    id: state.nextGeneratedId,
    parent_question_id: question.id,
    content_md: template.content_md,
    answer_md: template.answer_md,
    explanation_md: template.explanation_md,
    question_type: template.question_type,
    options: template.options ?? null,
    blanks: template.blanks ?? null,
    difficulty: isDifficulty(task.difficulty) ? task.difficulty : SEGMENT_DIFFICULTIES[targetIndex],
    target_index: targetIndex,
    model: 'deepseek-flash',
    prompt_version: 'generate_v1',
    validation_status: 'valid',
    created_at: nowIso(),
  })
  state.nextGeneratedId += 1
}

function scheduleTaskProgress(task: Task, state: MockState, question?: Question): void {
  const attempt = task.retry_index
  const targetIndex = isSegmentIndex(task.target_index) ? task.target_index : null
  const runningDelay = targetIndex ? 700 + targetIndex * 150 : 900
  const finishDelay = targetIndex ? 2000 + targetIndex * 600 : 2400

  setTimeout(() => {
    if (task.retry_index !== attempt) return

    if (task.status === 'queued') {
      task.status = 'running'
      task.started_at = nowIso()
    }
  }, runningDelay)

  setTimeout(() => {
    // A retry bumped retry_index, so this timer belongs to a stale attempt.
    if (task.retry_index !== attempt) return
    if (task.status !== 'running') return

    if (
      task.stage === 'quiz' &&
      targetIndex === MOCK_FAILING_SEGMENT &&
      attempt === 0 &&
      question?.id === MOCK_FAILING_QUESTION_ID
    ) {
      task.status = 'failed'
      task.finished_at = nowIso()
      task.error_code = 'AI_INVALID_OUTPUT'
      task.error_message = '该段生成结果暂不可用（Mock 首次失败，重试可通过）。'
      question.updated_at = nowIso()
      return
    }

    task.status = 'done'
    task.finished_at = nowIso()

    if (!question) return

    if (task.stage === 'analysis') {
      const demo = buildMockAnalysis(question)
      if (!question.analysis) question.analysis = demo.analysis
      if (!(question.answer_md || '').trim()) question.answer_md = demo.answer
      if (!(question.explanation_md || '').trim()) question.explanation_md = demo.explanation
      if (!question.subject.trim() || question.subject === '待分析') {
        question.subject = demo.subject
        question.question_type = demo.question_type
      }
      question.tags = ensureTags(state, [
        ...question.tags.map((tag) => tag.name),
        ...demo.analysis.knowledge_points,
      ])
      question.updated_at = nowIso()
      return
    }

    if (targetIndex) materializeSegmentQuestion(state, question, task)
    else materializeGeneratedQuestions(state, question)

    question.updated_at = nowIso()
  }, finishDelay)
}

function findQuestion(state: MockState, id: number): Question | undefined {
  return state.questions.find((question) => question.id === id)
}

interface SegmentTarget {
  index: GenerationTargetIndex
  difficulty: Difficulty
}

type SegmentTargetResult = { ok: true; targets: SegmentTarget[] } | { ok: false; error: string }

function defaultSegmentTargets(): SegmentTarget[] {
  return SEGMENT_INDEXES.map((index) => ({
    index,
    difficulty: SEGMENT_DIFFICULTIES[index],
  }))
}

function readSegmentTargets(config: AxiosRequestConfig): SegmentTargetResult {
  const body = readBody<Record<string, unknown>>(config)
  if (!body || Object.keys(body).length === 0) {
    return { ok: true, targets: defaultSegmentTargets() }
  }

  const hasTargetIndex = body.target_index !== undefined && body.target_index !== null
  const hasDifficulties = body.difficulties !== undefined && body.difficulties !== null
  const hasDifficulty = body.difficulty !== undefined && body.difficulty !== null

  if (hasDifficulty && !hasTargetIndex) {
    return {
      ok: false,
      error: '整组生成请用 difficulties；difficulty 只在指定 target_index 时给',
    }
  }

  if (hasTargetIndex && hasDifficulties) {
    return { ok: false, error: 'target_index 与 difficulties 不能同时提交' }
  }

  if (hasTargetIndex) {
    const targetIndex = body.target_index
    if (!isSegmentIndex(targetIndex)) {
      return { ok: false, error: 'target_index 必须是 1、2 或 3' }
    }

    let difficulty = SEGMENT_DIFFICULTIES[targetIndex]
    if (hasDifficulty) {
      const requestedDifficulty = body.difficulty
      if (!isDifficulty(requestedDifficulty)) {
        return { ok: false, error: 'difficulty 必须是 easy、medium 或 hard' }
      }
      difficulty = requestedDifficulty
    }

    return { ok: true, targets: [{ index: targetIndex, difficulty }] }
  }

  if (hasDifficulties) {
    const rawDifficulties = body.difficulties
    if (!Array.isArray(rawDifficulties) || rawDifficulties.length !== 3) {
      return { ok: false, error: '整组生成需要长度为 3 的 difficulties 数组' }
    }

    const targets: SegmentTarget[] = []
    for (let offset = 0; offset < rawDifficulties.length; offset += 1) {
      const item = rawDifficulties[offset]
      if (!isDifficulty(item)) {
        return { ok: false, error: 'difficulties 中的难度必须是 easy、medium 或 hard' }
      }
      targets.push({ index: SEGMENT_INDEXES[offset], difficulty: item })
    }

    return { ok: true, targets }
  }

  return { ok: true, targets: defaultSegmentTargets() }
}

export function setupMocks(): void {
  if (adapter) return

  const state = createMockState()
  // Dev-only in-memory store: a real backend encrypts this key at rest and never returns it.
  const aiConfigs = new Map<number, MockAiConfig>()
  const preferences = new Map<number, PreferenceSettings>()

  for (const task of state.tasks) {
    if (task.status === 'queued' || task.status === 'running') {
      scheduleTaskProgress(task, state, findQuestion(state, task.question_id))
    }
  }

  adapter = new MockAdapter(apiClient, { delayResponse: LATENCY_MS })

  adapter.onPost('/auth/register').reply((config) => {
    const body = readBody<RegisterPayload>(config)
    if (!body || typeof body.username !== 'string' || typeof body.password !== 'string') {
      return apiError(400, 'VALIDATION_ERROR', '请填写用户名和密码')
    }

    const username = body.username.trim()
    if (username.length < 3 || username.length > 32) {
      return apiError(400, 'VALIDATION_ERROR', '用户名需为 3–32 个字符')
    }
    if (!/^[A-Za-z0-9_\u4e00-\u9fff]+$/.test(username)) {
      return apiError(400, 'VALIDATION_ERROR', '用户名只能包含字母、数字、下划线、中文')
    }
    if (body.password.length < 8) {
      return apiError(400, 'VALIDATION_ERROR', '密码至少 8 位')
    }
    if (state.users.some((user) => user.username === username)) {
      return apiError(409, 'USERNAME_TAKEN', '用户名已被使用')
    }

    const user: MockUser = {
      id: state.nextUserId,
      username,
      password: body.password,
      email: body.email?.trim() || null,
      created_at: nowIso(),
      role: 'student',
      must_change_password: false,
    }
    state.nextUserId += 1
    state.users.push(user)

    return [200, authResponse(user)]
  })

  adapter.onPost('/auth/login').reply((config) => {
    const body = readBody<LoginPayload>(config)
    if (!body || typeof body.username !== 'string' || typeof body.password !== 'string') {
      return apiError(400, 'VALIDATION_ERROR', '请填写用户名和密码')
    }

    const user = state.users.find(
      (item) => item.username === body.username.trim() && item.password === body.password,
    )
    if (!user) {
      return apiError(401, 'AUTH_INVALID_CREDENTIALS', '用户名或密码错误')
    }

    return [200, authResponse(user)]
  })

  // FE-040：公开密码申请在 mock 下也返回固定 202，不区分账号是否存在。
  adapter.onPost('/auth/password-reset-requests').reply((config) => {
    const body = readBody<PasswordResetSubmitPayload>(config)
    if (!body || typeof body.username !== 'string' || body.username.trim().length < 3) {
      return apiError(400, 'VALIDATION_ERROR', '请填写用户名')
    }
    return [202, { message: '如果账号存在，申请已提交' }]
  })

  adapter.onGet('/auth/me').reply((config) => {
    const user = authorizedUser(config, state)
    if (!user) return unauthorized()

    return [200, toPublicUser(user)]
  })

  // FE-038：改密 mock 与 BE-029 契约保持一致；真实后端会把旧 token 作废，
  // 前端在成功后统一清会话回登录页。
  adapter.onPost('/auth/change-password').reply((config) => {
    const user = authorizedUser(config, state)
    if (!user) return unauthorized()

    const body = readBody<ChangePasswordPayload>(config)
    if (
      !body ||
      typeof body.current_password !== 'string' ||
      typeof body.new_password !== 'string'
    ) {
      return apiError(400, 'VALIDATION_ERROR', '请填写当前密码和新密码')
    }

    if (user.password !== body.current_password) {
      return apiError(401, 'AUTH_INVALID_CREDENTIALS', '当前密码不正确')
    }

    const next = body.new_password
    if (next.length < MIN_PASSWORD_LENGTH) {
      return apiError(400, 'VALIDATION_ERROR', `新密码至少 ${MIN_PASSWORD_LENGTH} 位`)
    }
    if (utf8ByteLength(next) > MAX_PASSWORD_BYTES) {
      return apiError(
        400,
        'VALIDATION_ERROR',
        `新密码最多 ${MAX_PASSWORD_BYTES} 字节（中文约 24 个字）`,
      )
    }
    if (next === body.current_password) {
      return apiError(400, 'VALIDATION_ERROR', '新密码不能与当前密码相同')
    }

    user.password = next
    return [204, null]
  })

  adapter.onGet('/settings/ai').reply((config) => {
    const user = authorizedUser(config, state)
    if (!user) return unauthorized()

    return [200, toAiSettings(aiConfigs.get(user.id))]
  })

  adapter.onPut('/settings/ai').reply((config) => {
    const user = authorizedUser(config, state)
    if (!user) return unauthorized()

    const body = readBody<Record<string, unknown>>(config)
    if (!body) return apiError(400, 'VALIDATION_ERROR', '请求体格式不正确')
    if (!isAiProvider(body.provider)) {
      return apiError(400, 'VALIDATION_ERROR', '请选择有效的 API 提供方')
    }

    const provider = body.provider
    const model = typeof body.model === 'string' ? body.model.trim() : ''
    if (!model) return apiError(400, 'VALIDATION_ERROR', '请填写模型名称')

    const apiKey = typeof body.api_key === 'string' ? body.api_key.trim() : ''
    if (apiKey.length < MIN_API_KEY_LENGTH) {
      return apiError(400, 'VALIDATION_ERROR', `API Key 至少 ${MIN_API_KEY_LENGTH} 个字符`)
    }

    const rawBaseUrl = body.base_url
    if (rawBaseUrl !== undefined && rawBaseUrl !== null && typeof rawBaseUrl !== 'string') {
      return apiError(400, 'VALIDATION_ERROR', 'Base URL 格式不正确')
    }
    const baseUrl = typeof rawBaseUrl === 'string' ? rawBaseUrl.trim() : ''
    if (baseUrl) {
      if (provider !== 'openai_compatible') {
        return apiError(400, 'VALIDATION_ERROR', '自定义 Base URL 仅适用于 OpenAI 兼容模式')
      }
      if (!isHttpsUrl(baseUrl)) {
        return apiError(400, 'VALIDATION_ERROR', 'Base URL 必须是 https:// 地址')
      }
    }

    const record: MockAiConfig = {
      provider,
      base_url: baseUrl || null,
      model,
      api_key: apiKey,
      updated_at: nowIso(),
    }
    aiConfigs.set(user.id, record)

    return [200, toAiSettings(record)]
  })

  adapter.onDelete('/settings/ai').reply((config) => {
    const user = authorizedUser(config, state)
    if (!user) return unauthorized()

    aiConfigs.delete(user.id)
    return [204, null]
  })

  adapter.onGet('/settings/preferences').reply((config) => {
    const user = authorizedUser(config, state)
    if (!user) return unauthorized()

    return [200, preferences.get(user.id) ?? defaultPreferences()]
  })

  adapter.onPut('/settings/preferences').reply((config) => {
    const user = authorizedUser(config, state)
    if (!user) return unauthorized()

    const body = readBody<Record<string, unknown>>(config)
    if (!body || typeof body.enforce_same_question_type !== 'boolean') {
      return apiError(400, 'VALIDATION_ERROR', 'enforce_same_question_type 必须是布尔值')
    }

    const record: PreferenceSettings = {
      enforce_same_question_type: body.enforce_same_question_type,
      updated_at: nowIso(),
    }
    preferences.set(user.id, record)
    return [200, record]
  })

  adapter.onPost('/uploads/images').reply(async (config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const file = readUploadFile(config)
    if (!file) return apiError(400, 'VALIDATION_ERROR', '请选择要上传的图片')

    const { width, height } = await readImageSize(file)
    const imagePath = `uploads/1/mock-${mockImageSequence}.${mockImageExtension(file)}`
    mockImageSequence += 1

    const result: ImageUploadResult = {
      image_path: imagePath,
      url: createMockImageUrl(file),
      width,
      height,
    }
    return [200, result]
  })

  adapter.onPost('/questions/from-image').reply(async (config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const body = readBody<{ image_path?: unknown; subject?: unknown }>(config)
    if (!body || typeof body.image_path !== 'string' || !body.image_path.trim()) {
      return apiError(400, 'VALIDATION_ERROR', '缺少图片路径')
    }

    await sleep(500)

    const result: ImageExtractionResult = {
      image_path: body.image_path,
      questions: [
        {
          index: 1,
          content_md: String.raw`求函数 $f(x)=x^3-3x^2+2$ 的极值。`,
          question_type: 'solve',
          subject: '高等数学',
          difficulty: 'medium',
          options: null,
          blanks: null,
          has_figure: false,
          warnings: [],
        },
        {
          index: 2,
          content_md: String.raw`设 $A=\begin{pmatrix}2&1\\1&2\end{pmatrix}$，则 $A$ 的特征值为 ___ 和 ___。`,
          question_type: 'blank',
          subject: '线性代数',
          difficulty: 'medium',
          options: null,
          blanks: [
            { index: 1, answer_md: '$3$' },
            { index: 2, answer_md: '$1$' },
          ],
          has_figure: false,
          warnings: ['第二个空位的答案可能有误，请核对'],
          incomplete: true,
        },
        {
          index: 3,
          content_md: String.raw`一质点沿直线做匀加速运动，初速度为 $2\ \mathrm{m/s}$，加速度为 $1\ \mathrm{m/s^2}$，则 $t=3\ \mathrm{s}$ 时的速度为（ ）。`,
          question_type: 'choice',
          subject: '大学物理',
          difficulty: 'easy',
          options: [
            { label: 'A', content_md: '$3\\ \\mathrm{m/s}$' },
            { label: 'B', content_md: '$5\\ \\mathrm{m/s}$' },
            { label: 'C', content_md: '$6\\ \\mathrm{m/s}$' },
            { label: 'D', content_md: '$9\\ \\mathrm{m/s}$' },
          ],
          blanks: null,
          has_figure: true,
          warnings: ['含图，暂只提取文字'],
          incomplete: true,
        },
      ],
      warnings: [],
    }

    return [200, result]
  })

  adapter.onGet('/questions').reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const page = readPositiveInt(config, 'page', 1)
    const pageSize = Math.min(readPositiveInt(config, 'page_size', 20), 100)
    const subject = readQuery(config, 'subject')
    const tag = readQuery(config, 'tag')
    const masteryStatus = readQuery(config, 'mastery_status')
    const search = readQuery(config, 'q')?.toLowerCase() ?? null
    const ascending = readQuery(config, 'sort') === 'created_at_asc'

    const filtered = state.questions.filter((question) => {
      if (subject && question.subject !== subject) return false
      if (tag && !question.tags.some((item) => item.name === tag)) return false
      if (masteryStatus && question.mastery_status !== masteryStatus) return false
      if (search) {
        const searchable = [
          question.content_md,
          question.answer_md ?? '',
          question.explanation_md ?? '',
          ...question.tags.map((item) => item.name),
        ]
          .join(' ')
          .toLowerCase()
        if (!searchable.includes(search)) return false
      }
      return true
    })

    const sorted = [...filtered].sort((a, b) =>
      ascending
        ? a.created_at.localeCompare(b.created_at) || a.id - b.id
        : b.created_at.localeCompare(a.created_at) || b.id - a.id,
    )
    const start = (page - 1) * pageSize

    return [
      200,
      {
        items: sorted.slice(start, start + pageSize).map(toListItem),
        total: sorted.length,
        page,
        page_size: pageSize,
      },
    ]
  })

  adapter.onGet('/subjects').reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const counts = new Map<string, number>()
    for (const question of state.questions) {
      counts.set(question.subject, (counts.get(question.subject) ?? 0) + 1)
    }
    const names = new Set([...mockSubjectDirectory, ...counts.keys(), '待分类'])
    return [
      200,
      {
        items: [...names]
          .filter((name) => name && name !== '全部错题')
          .map((name) => ({
            name,
            question_count: counts.get(name) ?? 0,
            system: name === '待分析' || name === '待分类',
          })),
      },
    ]
  })

  adapter.onPost('/subjects').reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const body = readBody<{ name?: unknown }>(config)
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    if (!name || name.length > 32) {
      return apiError(400, 'VALIDATION_ERROR', '学科名需要 1–32 个字符')
    }
    if (name === '待分析' || name === '待分类' || name === '全部错题') {
      return apiError(400, 'VALIDATION_ERROR', '系统书目不能手动新建')
    }
    if (mockSubjectDirectory.has(name) || state.questions.some((q) => q.subject === name)) {
      return apiError(409, 'VALIDATION_ERROR', '这个错题本已经存在')
    }
    mockSubjectDirectory.add(name)
    return [200, { name, question_count: 0, system: false }]
  })

  adapter.onDelete(/^\/subjects\/[^/]+$/).reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const name = decodeURIComponent((config.url ?? '').split('/').pop() ?? '')
    if (name === '待分析' || name === '待分类') {
      return apiError(400, 'VALIDATION_ERROR', '系统书目不能删除')
    }
    const moved = state.questions.filter((q) => q.subject === name).length
    if (!mockSubjectDirectory.has(name) && moved === 0) {
      return apiError(404, 'NOT_FOUND', '错题本不存在')
    }
    for (const question of state.questions) {
      if (question.subject === name) question.subject = '待分类'
    }
    mockSubjectDirectory.delete(name)
    return [200, { moved }]
  })

  adapter.onPost('/questions').reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const body = readBody<QuestionCreate>(config)
    if (
      !body ||
      typeof body.subject !== 'string' ||
      !body.subject.trim() ||
      typeof body.content_md !== 'string' ||
      !body.content_md.trim() ||
      !isQuestionType(body.question_type)
    ) {
      return apiError(400, 'VALIDATION_ERROR', '学科、题干和题型不能为空')
    }

    const timestamp = nowIso()
    const question: Question = {
      id: state.nextQuestionId,
      subject: body.subject.trim(),
      source_type: body.source_type === 'image' ? 'image' : 'text',
      content_md: body.content_md,
      answer_md: body.answer_md ?? null,
      explanation_md: body.explanation_md ?? null,
      question_type: body.question_type,
      options: body.options ?? null,
      blanks: body.blanks ?? null,
      analysis: null,
      mastery_status: 'unmastered',
      tags: ensureTags(state, body.tags ?? []),
      image_path: body.image_path ?? null,
      crop_box: null,
      created_at: timestamp,
      updated_at: timestamp,
    }
    state.nextQuestionId += 1
    state.questions.push(question)

    const task: Task = {
      id: state.nextTaskId,
      question_id: question.id,
      stage: 'analysis',
      status: 'queued',
      target_index: null,
      retry_index: 0,
      error_code: null,
      created_at: timestamp,
      started_at: null,
      finished_at: null,
    }
    state.nextTaskId += 1
    state.tasks.push(task)
    scheduleTaskProgress(task, state, question)

    return [201, { question, task_id: task.id }]
  })

  adapter.onGet(/^\/questions\/\d+$/).reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const match = /^\/questions\/(\d+)$/.exec(config.url ?? '')
    const question = match ? findQuestion(state, Number.parseInt(match[1], 10)) : undefined
    if (!question) return apiError(404, 'QUESTION_NOT_FOUND', '错题不存在或已删除')

    const includeGenerated = readQuery(config, 'include') === 'generated'
    return [200, buildDetail(question, state, includeGenerated)]
  })

  adapter.onPatch(/^\/questions\/\d+$/).reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const match = /^\/questions\/(\d+)$/.exec(config.url ?? '')
    const question = match ? findQuestion(state, Number.parseInt(match[1], 10)) : undefined
    if (!question) return apiError(404, 'QUESTION_NOT_FOUND', '错题不存在或已删除')

    const body = readBody<Record<string, unknown>>(config)
    if (!body) return apiError(400, 'VALIDATION_ERROR', '请求体格式不正确')

    if (typeof body.subject === 'string' && body.subject.trim())
      question.subject = body.subject.trim()
    if (typeof body.content_md === 'string' && body.content_md.trim()) {
      question.content_md = body.content_md
    }
    if (typeof body.answer_md === 'string') question.answer_md = body.answer_md
    if (body.answer_md === null) question.answer_md = null
    if (typeof body.explanation_md === 'string') question.explanation_md = body.explanation_md
    if (body.explanation_md === null) question.explanation_md = null

    if (body.question_type !== undefined) {
      if (!isQuestionType(body.question_type)) {
        return apiError(400, 'VALIDATION_ERROR', '题型格式不正确')
      }
      question.question_type = body.question_type
    }
    if (body.options !== undefined) {
      if (body.options !== null && !Array.isArray(body.options)) {
        return apiError(400, 'VALIDATION_ERROR', '选项格式不正确')
      }
      question.options = body.options === null ? null : (body.options as QuestionOption[])
    }
    if (body.blanks !== undefined) {
      if (body.blanks !== null && !Array.isArray(body.blanks)) {
        return apiError(400, 'VALIDATION_ERROR', '空位格式不正确')
      }
      question.blanks = body.blanks === null ? null : (body.blanks as QuestionBlank[])
    }

    if (isMasteryStatus(body.mastery_status)) question.mastery_status = body.mastery_status

    if (Array.isArray(body.tags)) {
      question.tags = ensureTags(
        state,
        body.tags.filter((tag): tag is string => typeof tag === 'string'),
      )
    }

    if (body.analysis === null) {
      question.analysis = null
    } else if (body.analysis !== undefined) {
      const analysis = toAnalysis(body.analysis)
      if (!analysis) return apiError(400, 'VALIDATION_ERROR', '分析结果格式不正确')
      question.analysis = analysis
    }

    question.updated_at = nowIso()
    return [200, question]
  })

  adapter.onDelete(/^\/questions\/\d+$/).reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const match = /^\/questions\/(\d+)$/.exec(config.url ?? '')
    const questionId = match ? Number.parseInt(match[1], 10) : null
    if (questionId === null) return apiError(404, 'QUESTION_NOT_FOUND', '错题不存在或已删除')

    const index = state.questions.findIndex((question) => question.id === questionId)
    if (index === -1) return apiError(404, 'QUESTION_NOT_FOUND', '错题不存在或已删除')

    state.questions.splice(index, 1)
    state.generatedQuestions = state.generatedQuestions.filter(
      (item) => item.parent_question_id !== questionId,
    )
    state.tasks = state.tasks.filter((task) => task.question_id !== questionId)

    return [204, null]
  })

  adapter.onPost(/^\/questions\/\d+\/analyze$/).reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const match = /^\/questions\/(\d+)\/analyze$/.exec(config.url ?? '')
    const question = match ? findQuestion(state, Number.parseInt(match[1], 10)) : undefined
    if (!question) return apiError(404, 'QUESTION_NOT_FOUND', '错题不存在或已删除')

    const active = state.tasks.find(
      (task) =>
        task.question_id === question.id &&
        task.stage === 'analysis' &&
        (task.status === 'queued' || task.status === 'running'),
    )
    if (active) return [200, { task_id: active.id }]

    const task: Task = {
      id: state.nextTaskId,
      question_id: question.id,
      stage: 'analysis',
      status: 'queued',
      target_index: null,
      retry_index: 0,
      error_code: null,
      created_at: nowIso(),
      started_at: null,
      finished_at: null,
    }
    state.nextTaskId += 1
    state.tasks.push(task)
    scheduleTaskProgress(task, state, question)

    return [200, { task_id: task.id }]
  })

  adapter.onPost(/^\/questions\/\d+\/generate$/).reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const match = /^\/questions\/(\d+)\/generate$/.exec(config.url ?? '')
    const question = match ? findQuestion(state, Number.parseInt(match[1], 10)) : undefined
    if (!question) return apiError(404, 'QUESTION_NOT_FOUND', '错题不存在或已删除')

    const targetResult = readSegmentTargets(config)
    if (!targetResult.ok) return apiError(400, 'VALIDATION_ERROR', targetResult.error)

    const targets = targetResult.targets
    const singleSlot = targets.length === 1
    const timestamp = nowIso()

    if (singleSlot) {
      const slot = targets[0]
      state.generatedQuestions = state.generatedQuestions.filter(
        (item) => !(item.parent_question_id === question.id && item.target_index === slot.index),
      )
    } else {
      state.generatedQuestions = state.generatedQuestions.filter(
        (item) => item.parent_question_id !== question.id,
      )
    }

    const refs: GenerateTaskRef[] = []

    for (const target of targets) {
      const task: Task = {
        id: state.nextTaskId,
        question_id: question.id,
        stage: 'quiz',
        status: 'queued',
        target_index: target.index,
        difficulty: target.difficulty,
        retry_index: 0,
        error_code: null,
        error_message: null,
        created_at: timestamp,
        started_at: null,
        finished_at: null,
      }
      state.nextTaskId += 1
      state.tasks.push(task)
      scheduleTaskProgress(task, state, question)
      refs.push({
        task_id: task.id,
        target_index: target.index,
        difficulty: target.difficulty,
      })
    }

    return [200, { tasks: refs }]
  })

  adapter.onGet('/tasks').reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const questionId = readQuery(config, 'question_id')
    const status = readQuery(config, 'status')

    const items = state.tasks
      .filter((task) => {
        if (questionId !== null && task.question_id !== Number.parseInt(questionId, 10))
          return false
        if (status !== null && isTaskStatus(status) && task.status !== status) return false
        return true
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at))

    return [200, { items }]
  })

  adapter.onPost(/^\/tasks\/\d+\/retry$/).reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const match = /^\/tasks\/(\d+)\/retry$/.exec(config.url ?? '')
    const task = match
      ? state.tasks.find((item) => item.id === Number.parseInt(match[1], 10))
      : undefined
    if (!task) return apiError(404, 'TASK_NOT_FOUND', '任务不存在')

    task.status = 'queued'
    task.retry_index += 1
    task.error_code = null
    task.error_message = null
    task.started_at = null
    task.finished_at = null
    scheduleTaskProgress(task, state, findQuestion(state, task.question_id))

    return [200, task]
  })

  adapter.onPost(/^\/tasks\/\d+\/cancel$/).reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const match = /^\/tasks\/(\d+)\/cancel$/.exec(config.url ?? '')
    const task = match
      ? state.tasks.find((item) => item.id === Number.parseInt(match[1], 10))
      : undefined
    if (!task) return apiError(404, 'TASK_NOT_FOUND', '任务不存在')

    if (task.status !== 'queued') {
      return apiError(400, 'VALIDATION_ERROR', CANCEL_BLOCKED_MESSAGES[task.status])
    }

    task.status = 'canceled'
    task.finished_at = nowIso()
    task.error_code = null
    task.error_message = null

    return [200, task]
  })

  adapter.onGet('/drafts/me').reply((config) => {
    const user = authorizedUser(config, state)
    if (!user) return unauthorized()

    const draft = state.drafts.get(user.id)
    return draft ? [200, draft] : [204, null]
  })

  adapter.onPut('/drafts/me').reply((config) => {
    const user = authorizedUser(config, state)
    if (!user) return unauthorized()

    const body = readBody<DraftSavePayload>(config)
    if (!body || !isRecord(body.content)) {
      return apiError(400, 'VALIDATION_ERROR', '草稿内容格式不正确')
    }

    const existing = state.drafts.get(user.id)
    const baseVersion = typeof body.base_version === 'number' ? body.base_version : null
    if (existing && existing.version !== baseVersion) {
      return apiError(409, 'DRAFT_VERSION_CONFLICT', '草稿已在其他位置更新，请刷新后重试')
    }

    const draft: Draft = {
      content: body.content,
      version: existing ? existing.version + 1 : 1,
      updated_at: nowIso(),
    }
    state.drafts.set(user.id, draft)

    return [200, draft]
  })

  adapter.onDelete('/drafts/me').reply((config) => {
    const user = authorizedUser(config, state)
    if (!user) return unauthorized()

    state.drafts.delete(user.id)
    return [204, null]
  })

  adapter.onPost('/practice-records').reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const body = readBody<PracticeRecordCreate>(config)
    if (
      !body ||
      typeof body.generated_question_id !== 'number' ||
      typeof body.is_correct !== 'boolean' ||
      typeof body.duration_seconds !== 'number' ||
      body.duration_seconds < 0 ||
      body.duration_seconds > 3600
    ) {
      return apiError(400, 'VALIDATION_ERROR', '练习记录参数不正确')
    }

    const record: PracticeRecord = {
      id: state.nextPracticeId,
      generated_question_id: body.generated_question_id,
      user_answer: body.user_answer ?? null,
      is_correct: body.is_correct,
      duration_seconds: body.duration_seconds,
      created_at: nowIso(),
    }
    state.nextPracticeId += 1
    state.practiceRecords.push(record)

    return [201, record]
  })

  adapter.onGet('/practice/due').reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const limit = Math.min(readPositiveInt(config, 'limit', 6), 20)
    const subject = readQuery(config, 'subject')
    const now = new Date()
    const recordsByGenerated = new Map<number, PracticeRecord[]>()

    for (const record of state.practiceRecords) {
      const list = recordsByGenerated.get(record.generated_question_id) ?? []
      list.push(record)
      recordsByGenerated.set(record.generated_question_id, list)
    }

    const candidates = state.questions
      .filter((question) => !subject || question.subject === subject)
      .map((question): PracticeDueItem | null => {
        const generated = state.generatedQuestions.filter(
          (item) => item.parent_question_id === question.id,
        )
        if (generated.length === 0) return null

        const records = generated.flatMap((item) => recordsByGenerated.get(item.id) ?? [])
        const lastPracticedAt = records.length
          ? ([...records].sort((a, b) => a.created_at.localeCompare(b.created_at)).at(-1)
              ?.created_at ?? null)
          : null
        const dueReason = resolveDueReason(question.mastery_status, lastPracticedAt, now)
        if (!dueReason) return null

        // 05 §6.5：最近一次答错优先 → 练习次数少 → id
        const picked = [...generated].sort((a, b) => {
          const aRecords = recordsByGenerated.get(a.id) ?? []
          const bRecords = recordsByGenerated.get(b.id) ?? []
          const aLastWrong = aRecords
            .filter((record) => !record.is_correct)
            .map((record) => record.created_at)
            .sort()
            .at(-1)
          const bLastWrong = bRecords
            .filter((record) => !record.is_correct)
            .map((record) => record.created_at)
            .sort()
            .at(-1)
          if (Boolean(aLastWrong) !== Boolean(bLastWrong)) return aLastWrong ? -1 : 1
          if (aLastWrong && bLastWrong && aLastWrong !== bLastWrong) {
            return bLastWrong.localeCompare(aLastWrong)
          }
          if (aRecords.length !== bRecords.length) return aRecords.length - bRecords.length
          return a.id - b.id
        })[0]

        return {
          generated_question: picked,
          parent: {
            id: question.id,
            subject: question.subject,
            excerpt: makeExcerpt(question.content_md),
            mastery_status: question.mastery_status,
          },
          last_practiced_at: lastPracticedAt,
          due_reason: dueReason,
        }
      })
      .filter((item): item is PracticeDueItem => item !== null)
      .sort((a, b) => {
        const rank = { never: 0, unmastered_1d: 1, reviewing_3d: 2, mastered_7d: 3 }
        return (
          rank[a.due_reason] - rank[b.due_reason] ||
          (a.last_practiced_at ?? '').localeCompare(b.last_practiced_at ?? '') ||
          a.parent.id - b.parent.id
        )
      })

    const result: PracticeDueResponse = {
      items: candidates.slice(0, limit),
      total: candidates.length,
    }
    return [200, result]
  })

  adapter.onGet('/stats/overview').reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    return [200, buildStatsOverview(state)]
  })

  adapter.onGet('/practice-records').reply((config) => {
    if (!authorizedUser(config, state)) return unauthorized()

    const page = readPositiveInt(config, 'page', 1)
    const pageSize = Math.min(readPositiveInt(config, 'page_size', 20), 100)
    const generatedQuestionId = readQuery(config, 'generated_question_id')

    const filtered = state.practiceRecords.filter((record) => {
      if (generatedQuestionId === null) return true
      return record.generated_question_id === Number.parseInt(generatedQuestionId, 10)
    })
    const sorted = [...filtered].sort((a, b) => b.created_at.localeCompare(a.created_at))
    const start = (page - 1) * pageSize

    return [
      200,
      {
        items: sorted.slice(start, start + pageSize),
        total: sorted.length,
        page,
        page_size: pageSize,
      },
    ]
  })
}
