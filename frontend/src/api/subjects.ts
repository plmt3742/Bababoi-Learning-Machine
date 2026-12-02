import apiClient from './client'
import type { SubjectDeleteResult, SubjectList, SubjectSummary } from './types'

export async function listSubjects(): Promise<SubjectList> {
  const { data } = await apiClient.get<SubjectList>('/subjects')
  return data
}

export async function createSubject(name: string): Promise<SubjectSummary> {
  const { data } = await apiClient.post<SubjectSummary>('/subjects', { name })
  return data
}

export async function deleteSubject(name: string): Promise<SubjectDeleteResult> {
  const { data } = await apiClient.delete<SubjectDeleteResult>(
    `/subjects/${encodeURIComponent(name)}`,
  )
  return data
}
