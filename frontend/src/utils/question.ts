import type { Difficulty, MasteryStatus, QuestionType, ValidationStatus } from '../api/types'
import { parseApiTimeOrNull } from './time'

const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  choice: '选择题',
  blank: '填空题',
  solve: '解答题',
}

const MASTERY_STATUS_LABELS: Record<MasteryStatus, string> = {
  unmastered: '未掌握',
  reviewing: '复习中',
  mastered: '已掌握',
}

const MASTERY_STATUS_COLORS: Record<MasteryStatus, string> = {
  unmastered: 'red',
  reviewing: 'orange',
  mastered: 'green',
}

const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: '简单',
  medium: '中等',
  hard: '困难',
}

const DIFFICULTY_COLORS: Record<Difficulty, string> = {
  easy: 'green',
  medium: 'orange',
  hard: 'red',
}

const VALIDATION_STATUS_LABELS: Record<ValidationStatus, string> = {
  valid: '已校验',
  fallback: '降级生成',
  invalid: '未通过校验',
}

const KNOWLEDGE_POINT_DESCRIPTIONS: Record<string, string> = {
  单调性: '函数在区间上的增减趋势与判定',
  导数: '用变化率与切线斜率分析函数',
  极值: '局部最大值、最小值的判定与求解',
  极限: '数列与函数趋近某值时的变化趋势',
  积分: '累积量、面积与不定积分的计算',
  微分方程: '建立并求解含导数的方程',
  线性方程组: '用消元法或矩阵方法求解',
  矩阵: '线性变换与矩阵运算',
  特征值: '矩阵的固有方向与伸缩比例',
  概率: '随机事件与随机变量的取值规律',
}

const DEFAULT_KNOWLEDGE_DESCRIPTION = '从典型错题入手，梳理概念与常用解法'

export function questionTypeLabel(type: QuestionType | null | undefined): string {
  return type ? QUESTION_TYPE_LABELS[type] : '解答题'
}

export function masteryStatusLabel(status: MasteryStatus): string {
  return MASTERY_STATUS_LABELS[status]
}

export function masteryStatusColor(status: MasteryStatus): string {
  return MASTERY_STATUS_COLORS[status]
}

export function difficultyLabel(difficulty: Difficulty | null | undefined): string {
  return difficulty ? DIFFICULTY_LABELS[difficulty] : '未标注'
}

export function difficultyColor(difficulty: Difficulty | null | undefined): string {
  return difficulty ? DIFFICULTY_COLORS[difficulty] : 'gray'
}

export function validationStatusLabel(status: ValidationStatus): string {
  return VALIDATION_STATUS_LABELS[status]
}

export function knowledgePointDescription(name: string): string {
  return KNOWLEDGE_POINT_DESCRIPTIONS[name.trim()] ?? DEFAULT_KNOWLEDGE_DESCRIPTION
}

/** Readable one-line preview for queue rows; full markdown stays on the detail page. */
export function questionTextPreview(contentMd: string, limit = 96): string {
  const plain = contentMd
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\$\$([\s\S]*?)\$\$/g, ' $1 ')
    .replace(/\$([^$]+)\$/g, ' $1 ')
    .replace(/\\begin\{[^}]+\}/g, ' ')
    .replace(/\\end\{[^}]+\}/g, ' ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}^$]/g, '')
    .replace(/&/g, ' ')
    .replaceAll('\\\\', ' ')
    .replace(/[*#>~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (!plain || !/[\p{L}\p{N}]/u.test(plain)) return '题干待补全'
  return plain.length > limit ? `${plain.slice(0, limit)}…` : plain
}

function toDate(value: string): Date | null {
  return parseApiTimeOrNull(value)
}

export function formatDate(value: string): string {
  const date = toDate(value)
  if (!date) return value

  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

export function formatDateTime(value: string): string {
  const date = toDate(value)
  if (!date) return value

  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}
