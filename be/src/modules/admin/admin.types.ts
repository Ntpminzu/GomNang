import type { AuthDeps } from '../auth/auth.types.ts'
import type * as repository from './admin.repository.ts'
import type * as projects from '../projects/projects.repository.ts'
import type { ContributionEvents } from '../contributions/contributions.events.ts'
export type AdminDeps = Pick<AuthDeps, 'db' | 'auth'> & { admin: typeof repository; projects: typeof projects; events?: ContributionEvents }
export type CreateVerifierInput = { name: string; email: string; password: string; confirmPassword: string; phone?: string }
