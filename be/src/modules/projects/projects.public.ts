import { and, inArray, isNull, type SQL } from 'drizzle-orm'
import { PUBLIC_PROJECT_STATUSES } from '@gomnang/domain/types.ts'
import { projects } from '../../infrastructure/database/schema.ts'

/** SQL counterpart of domain isPublicProject; use only for public sources. */
export function publicProjectCondition(): SQL {
  return and(inArray(projects.status, [...PUBLIC_PROJECT_STATUSES]), isNull(projects.hiddenAt), isNull(projects.deletedAt))!
}
