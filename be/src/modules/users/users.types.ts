import type { AppDeps } from '../../common/types/dependencies.ts'
import type * as users from './users.repository.ts'
import type * as dashboard from '../dashboard/dashboard.repository.ts'
export type UsersDeps = AppDeps & { users: typeof users; dashboard: typeof dashboard }
