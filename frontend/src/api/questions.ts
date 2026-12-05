import apiClient from './client'
import type {
  Difficulty,
  GenerateQuestionsPayload,
  GenerateTaskRef,
  GenerateTasksResponse,
  GenerationTargetIndex,
  PaginatedResponse,
  Question,
  QuestionCreate,
  QuestionCreateResult,
  QuestionDetail,
  QuestionListItem,
  QuestionListQuery,
  QuestionUpdate,
  TaskIdResponse,
} from './types'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function toTargetIndex(value: unknown): GenerationTargetIndex | null {
  return value === 1 || value === 2 || value === 3 ? value : null
}

function toDifficulty(value: unknown): Difficulty | null {
  return value === 'easy' || value === 'medium' || value === 'hard' ? value : null
}

function toGenerateTaskRef(value: unknown): GenerateTaskRef | null {
  if (!isRecord(value) || typeof value.task_id !== 'number') return null

  return {
    task_id: value.task_id,
    target_index: toTargetIndex(value.target_index),
    difficulty: toDifficulty(value.difficulty),
  }
}

export function normalizeGenerateResponse(data: unknown): GenerateTasksResponse {
  if (!isRecord(data)) throw new Error('生成接口返回格式不正确')

  const rawTasks: unknown = data.tasks
  if (Array.isArray(rawTasks)) {
    const tasks: GenerateTaskRef[] = []
    for (const item of rawTasks) {
      const task = toGenerateTaskRef(item)
      if (task) tasks.push(task)
    }
    if (tasks.length > 0) {
      return data.reused === true ? { tasks, reused: true } : { tasks }
    }
  }

  throw new Error('生成接口返回格式不正确')
}

export async function listQuestions(
  params: QuestionListQuery = {},
): Promise<PaginatedResponse<QuestionListItem>> {
  const { data } = await apiClient.get<PaginatedResponse<QuestionListItem>>('/questions', {
    params,
  })
  return data
}

const QUESTION_PAGE_SIZE = 100
const QUESTION_PAGE_LIMIT = 20

/**
 * 取全量错题：类目与统计必须覆盖系统里所有错题本，而不只是第一页。
 * 失败时抛出，由调用方决定降级。
 */
export async function listAllQuestions(
  params: Omit<QuestionListQuery, 'page' | 'page_size'> = {},
): Promise<{ items: QuestionListItem[]; total: number }> {
  const first = await listQuestions({ ...params, page: 1, page_size: QUESTION_PAGE_SIZE })
  const items = [...first.items]
  let page = 1
  while (items.length < first.total && page < QUESTION_PAGE_LIMIT) {
    page += 1
    const next = await listQuestions({ ...params, page, page_size: QUESTION_PAGE_SIZE })
    if (next.items.length === 0) break
    items.push(...next.items)
  }
  return { items, total: first.total }
}

export async function getQuestion(
  id: number,
  options: { includeGenerated?: boolean } = {},
): Promise<QuestionDetail> {
  const { data } = await apiClient.get<QuestionDetail>(`/questions/${id}`, {
    params: options.includeGenerated ? { include: 'generated' } : undefined,
  })
  return data
}

export async function createQuestion(payload: QuestionCreate): Promise<QuestionCreateResult> {
  const { data } = await apiClient.post<QuestionCreateResult>('/questions', payload)
  return data
}

export async function updateQuestion(id: number, payload: QuestionUpdate): Promise<Question> {
  const { data } = await apiClient.patch<Question>(`/questions/${id}`, payload)
  return data
}

export async function removeQuestion(id: number): Promise<void> {
  await apiClient.delete(`/questions/${id}`)
}

export async function analyzeQuestion(id: number): Promise<TaskIdResponse> {
  const { data } = await apiClient.post<TaskIdResponse>(`/questions/${id}/analyze`)
  return data
}

export async function generateQuestions(
  id: number,
  payload?: GenerateQuestionsPayload,
): Promise<GenerateTasksResponse> {
  const { data } = await apiClient.post<unknown>(`/questions/${id}/generate`, payload)
  return normalizeGenerateResponse(data)
}
