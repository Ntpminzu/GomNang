import type { AppDeps } from '../../common/types/dependencies.ts'
import type * as projects from '../projects/projects.repository.ts'
import type * as users from '../users/users.repository.ts'
import type * as audit from '../../infrastructure/audit/audit.repository.ts'
import type * as verification from '../verification/verification.repository.ts'
import type { ContributionEvents } from '../contributions/contributions.events.ts'
export type ProjectsDeps = AppDeps & {
  projects: typeof projects
  users: typeof users
  audit: typeof audit
  events?: ContributionEvents
}

export type ProjectDetailDeps = ProjectsDeps & { verification: Pick<typeof verification, 'loadSubmissionHistory'> }
