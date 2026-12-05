/**
 * API contract types (05-architecture §5–§6, snake_case in and out).
 *
 * Keep this file free of runtime code so it can be imported with `import type`
 * from anywhere without pulling Axios into the bundle.
 */

export type QuestionType = 'choice' | 'blank' | 'solve'
export type SourceType = 'text' | 'image'
export type Difficulty = 'easy' | 'medium' | 'hard'
export type MasteryStatus = 'unmastered' | 'reviewing' | 'mastered'
export type TaskStage = 'analysis' | 'quiz'
export type TaskStatus = 'queued' | 'running' | 'done' | 'failed' | 'canceled'
export type ValidationStatus = 'valid' | 'invalid' | 'fallback'

export type UserRole = 'student' | 'admin'

export interface User {
  id: number
  username: string
  email: string | null
  created_at: string
  role: UserRole
  /** BE-030: true while the account still uses a temporary password. */
  must_change_password: boolean
  /**
   * BE-030: optional expiry exposed by /auth/me so the client can distinguish
   * "must change now" from "temporary password already expired".
   */
  temp_password_expires_at?: string | null
}

export interface AuthResponse {
  user: User
  /** BE-030: mirrors `user.must_change_password` so login can gate immediately. */
  must_change_password: boolean
}

export interface LoginPayload {
  username: string
  password: string
}

export interface RegisterPayload {
  username: string
  password: string
  email?: string
}

/** FE-038 / BE-029: authenticated password change. Confirmation is frontend-only. */
export interface ChangePasswordPayload {
  current_password: string
  new_password: string
}

/** FE-040 / BE-030: public password-reset application. */
export interface PasswordResetSubmitPayload {
  username: string
  email?: string | null
  reason?: string
}

export interface PasswordResetSubmitResponse {
  message: string
}

export interface PaginatedResponse<T> {
  items: T[]
  total: number
  page: number
  page_size: number
}

export interface SubjectSummary {
  name: string
  question_count: number
  system: boolean
}

export interface SubjectList {
  items: SubjectSummary[]
}

export interface SubjectDeleteResult {
  moved: number
}

export interface QuestionTag {
  id: number
  name: string
  type: string
}

export interface QuestionOption {
  label: string
  content_md: string
}

export interface QuestionBlank {
  index: number
  answer_md: string
}

export interface Analysis {
  topic_type: string
  difficulty: Difficulty
  knowledge_points: string[]
  error_reasons: string[]
  solution_summary: string
  answer_md?: string | null
  explanation_md?: string | null
}

export interface Question {
  id: number
  subject: string
  source_type: SourceType
  content_md: string
  answer_md: string | null
  explanation_md: string | null
  question_type: QuestionType
  options: QuestionOption[] | null
  blanks: QuestionBlank[] | null
  analysis: Analysis | null
  difficulty?: Difficulty | null
  mastery_status: MasteryStatus
  tags: QuestionTag[]
  image_path: string | null
  crop_box: number[] | null
  created_at: string
  updated_at: string
}

export interface QuestionListItem {
  id: number
  subject: string
  question_type: QuestionType
  excerpt: string
  mastery_status: MasteryStatus
  tags: QuestionTag[]
  image_path?: string | null
  created_at: string
}

export interface QuestionCreate {
  subject: string
  source_type?: SourceType
  question_type: QuestionType
  content_md: string
  answer_md?: string | null
  explanation_md?: string | null
  options?: QuestionOption[] | null
  blanks?: QuestionBlank[] | null
  tags?: string[]
  image_path?: string | null
}

export interface QuestionUpdate {
  subject?: string
  content_md?: string
  answer_md?: string | null
  explanation_md?: string | null
  mastery_status?: MasteryStatus
  tags?: string[]
  analysis?: Analysis | null
  question_type?: QuestionType
  options?: QuestionOption[] | null
  blanks?: QuestionBlank[] | null
}

export interface QuestionCreateResult {
  question: Question
  task_id: number
}

export interface GeneratedQuestion {
  id: number
  parent_question_id: number
  content_md: string
  answer_md: string
  explanation_md: string
  question_type: QuestionType | null
  options: QuestionOption[] | null
  blanks: QuestionBlank[] | null
  difficulty: Difficulty | null
  /** FE-023: 1/2/3 for the three-segment generation; null/absent for legacy rows. */
  target_index?: GenerationTargetIndex | null
  model: string | null
  prompt_version: string | null
  validation_status: ValidationStatus
  created_at: string
  /** Aggregated practice status when the backend provides it (v0.5 field group). */
  practice_count?: number
  correct_count?: number
  last_practiced_at?: string | null
}

export interface Task {
  id: number
  question_id: number
  stage: TaskStage
  status: TaskStatus
  target_index: number | null
  retry_index: number
  error_code: string | null
  /** FE-023: backend may surface a human-readable failure reason alongside the code. */
  error_message?: string | null
  /** FE-023: difficulty assigned to this generation segment. */
  difficulty?: Difficulty | null
  created_at: string
  started_at: string | null
  finished_at: string | null
}

export interface QuestionDetail extends Question {
  tasks: Task[]
  generated_questions: GeneratedQuestion[]
}

export interface TaskIdResponse {
  task_id: number
}

export interface TaskListResponse {
  items: Task[]
  total?: number
  page?: number
  page_size?: number
}

export interface Draft {
  content: Record<string, unknown>
  version: number
  updated_at: string
}

export interface DraftSavePayload {
  content: Record<string, unknown>
  base_version: number | null
  client_updated_at: string
}

export interface PracticeRecord {
  id: number
  generated_question_id: number
  user_answer: string | null
  is_correct: boolean
  /** server = 选择题由后端判定；client = 填空/解答保留学生自评（#156 P2-16）。 */
  grading_source: 'server' | 'client'
  duration_seconds: number
  /** #127：点「不会」时可选的一键错因。 */
  error_reason: PracticeErrorReason | null
  created_at: string
}

export type PracticeErrorReason = 'stuck' | 'formula' | 'careless' | 'misread'

export interface PracticeRecordCreate {
  generated_question_id: number
  user_answer?: string | null
  is_correct: boolean
  duration_seconds: number
  error_reason?: PracticeErrorReason | null
}

export type PracticeDueReason = 'never' | 'unmastered_1d' | 'reviewing_3d' | 'mastered_7d'

export interface PracticeDueParent {
  id: number
  subject: string
  excerpt: string
  mastery_status: MasteryStatus
}

export interface PracticeDueItem {
  generated_question: GeneratedQuestion
  parent: PracticeDueParent
  last_practiced_at: string | null
  due_reason: PracticeDueReason
}

export interface PracticeDueResponse {
  items: PracticeDueItem[]
  total: number
}

export interface PracticeDueQuery {
  limit?: number
  subject?: string
}

export interface QuestionListQuery {
  page?: number
  page_size?: number
  subject?: string
  tag?: string
  mastery_status?: MasteryStatus
  q?: string
  created_from?: string
  created_to?: string
  sort?: 'created_at_desc' | 'created_at_asc'
}

export interface TaskListQuery {
  question_id?: number
  status?: TaskStatus
}

export interface PracticeRecordListQuery {
  page?: number
  page_size?: number
  generated_question_id?: number
}

export interface StatsWeakKnowledgePoint {
  name: string
  wrong_count: number
  total_count: number
  /** Correct practice ratio for this knowledge point, in the 0–1 range. */
  accuracy: number
}

export interface StatsTrendPoint {
  /** UTC calendar day in `YYYY-MM-DD` form. */
  date: string
  practice_count: number
  correct_count: number
}

export interface StatsOverview {
  total_questions: number
  total_generated_questions: number
  total_practice_records: number
  accuracy: number
  mastered_count: number
  reviewing_count: number
  unmastered_count: number
  weak_knowledge_points: StatsWeakKnowledgePoint[]
  recent_trend: StatsTrendPoint[]
  updated_at: string
  /** v0.5 field group; absent until the backend provides them. */
  total_duration_seconds?: number
  average_duration_seconds?: number
}

export interface ApiErrorDetail {
  code: string
  message: string
  request_id: string
}

export interface ApiErrorResponse {
  detail: ApiErrorDetail
}

/* ---------------------------------------------------------------------------
 * Image intake v2 (FE-016 / FE-021, 05-architecture §6.2 + ADR-004)
 * ------------------------------------------------------------------------- */

export interface ImageUploadResult {
  /** Relative storage path; send this back to `/questions/from-image`. */
  image_path: string
  /** Preview URL (mock: blob URL; backend: authenticated asset URL). */
  url: string
  width: number
  height: number
}

export interface ExtractedImageQuestion {
  /** 1-based reading-order index; rendered as ① ② ③… */
  index: number
  content_md: string
  question_type: QuestionType
  /** AI 初判学科；前端用于预填保存表单，用户可修改。 */
  subject?: string | null
  difficulty?: Difficulty | null
  options: QuestionOption[] | null
  blanks: QuestionBlank[] | null
  has_figure: boolean
  warnings: string[]
  /** Backend may flag a partially readable item; editable but highlighted. */
  incomplete?: boolean
}

export interface ImageExtractionResult {
  image_path: string
  questions: ExtractedImageQuestion[]
  warnings: string[]
}

/* -------------------------------------------------------------------------
 * FE-023 · three-segment concurrent generation (ADR-006)
 * The backend answers with `{ tasks: [...] }` only; there is no top-level `task_id`.
 * ---------------------------------------------------------------------- */

export type GenerationTargetIndex = 1 | 2 | 3

export interface GenerateQuestionsPayload {
  /**
   * Whole-group generation: exactly 3 difficulty tiers, duplicates allowed.
   * Cannot be combined with `target_index`.
   */
  difficulties?: Difficulty[]
  /**
   * Single-segment regeneration: the card slot (1–3). `difficulty` is an
   * independent tier, so `target_index: 3, difficulty: 'easy'` is valid.
   */
  target_index?: GenerationTargetIndex
  /** Difficulty tier for a single `target_index`; never valid on its own. */
  difficulty?: Difficulty
  /** 覆盖已生成结果（#156 P1-6）；未传时后端复用既有题目。 */
  force?: boolean
}

export interface GenerateTaskRef {
  task_id: number
  target_index: GenerationTargetIndex | null
  difficulty: Difficulty | null
}

export interface GenerateTasksResponse {
  tasks: GenerateTaskRef[]
  reused?: boolean
}

/* ---------------------------------------------------------------------------
 * Personal settings · BYOK (P1; backend stores keys encrypted at rest)
 * GET/PUT /settings/ai return AiSettings; the raw key is never returned.
 * ------------------------------------------------------------------------- */

export type AiProvider = 'deepseek' | 'openai_compatible'

export interface AiSettings {
  configured: boolean
  provider: AiProvider
  base_url: string | null
  model: string
  /** Server-side mask only, e.g. `sk-****abcd`; never the full key. */
  api_key_masked: string | null
  updated_at: string | null
}

export interface AiSettingsUpdate {
  provider: AiProvider
  base_url?: string | null
  model: string
  api_key: string
}

/* ---------------------------------------------------------------------------
 * Personal settings · generation preferences (BE-026)
 * GET/PUT /settings/preferences; default enforce_same_question_type = true.
 * ------------------------------------------------------------------------- */

export interface PreferenceSettings {
  enforce_same_question_type: boolean
  updated_at: string | null
}

export interface PreferenceSettingsUpdate {
  enforce_same_question_type: boolean
}
