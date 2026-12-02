import { buildDashboard, toProfile } from '@gomnang/domain/dashboard.ts'
import type { UserRow } from '@gomnang/domain/types.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import type { DashboardDeps } from './dashboard.types.ts'

export async function myDashboard(deps: DashboardDeps, user: UserRow) {
  // Totals and work counts must observe the same confirmation state.
  const source = await deps.db.transaction((tx) => deps.dashboard.sourceFor(tx, user), { isolationLevel: 'repeatable read' })
  return buildDashboard(user, source, deps.today())
}

export async function profile(deps: DashboardDeps, id: string) {
  const user = await deps.users.findUser(deps.db, id)
  if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng.')
  // Hồ sơ công khai: chỉ lấy phần của chính người đó, không kèm hàng chờ xác minh dù họ là người xác minh.
  return toProfile(user, await deps.dashboard.sourceForPublicProfile(deps.db, user.id))
}
