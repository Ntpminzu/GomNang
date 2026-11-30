import { and, inArray, isNull } from 'drizzle-orm'
import { redactAssessmentReferences, type AssessmentResult } from '@gomnang/domain/assess.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { projects } from '../../infrastructure/database/schema.ts'

export async function visibleAssessmentReferences<T extends AssessmentResult>(exec: Exec, rows: T[]): Promise<T[]> {
  const ids = [...new Set(rows.flatMap((row) => row.similarProjects.map((project) => project.id)))]
  if (!ids.length) return rows
  const visible = await exec.select({ id: projects.id }).from(projects).where(and(inArray(projects.id, ids),
    isNull(projects.hiddenAt), isNull(projects.deletedAt)))
  const visibleIds = new Set(visible.map((project) => project.id))
  return rows.map((row) => redactAssessmentReferences(row, visibleIds))
}
