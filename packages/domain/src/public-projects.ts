import { PUBLIC_PROJECT_STATUSES, type ProjectRow } from './types.ts'

export type PublicProjectState = Pick<ProjectRow, 'status' | 'hiddenAt' | 'deletedAt'>

/** Dùng khi còn raw flags, trước khi Summary bỏ thông tin quản trị. */
export function isPublicProject(project: PublicProjectState): boolean {
  return PUBLIC_PROJECT_STATUSES.includes(project.status) && project.hiddenAt == null && project.deletedAt == null
}
