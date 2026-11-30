import { toMember } from '@gomnang/domain/views.ts'
import type { UsersDeps } from './users.types.ts'
import type { UpdateProfileInput } from '@gomnang/domain/types.ts'
import { toProfile } from '@gomnang/domain/dashboard.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import { log } from '../../infrastructure/logging/logger.ts'

export async function updateMyProfile(deps: UsersDeps, userId: string, input: UpdateProfileInput) {
  const profile = await deps.db.transaction(async (tx) => {
    const user = await deps.users.updateProfile(tx, userId, input)
    if (!user) throw new HttpError(401, 'INVALID_TOKEN', 'Phiên không hợp lệ hoặc đã hết hạn.')
    return toProfile(user, await deps.dashboard.sourceFor(tx, { id: user.id, role: 'user' }))
  })
  log('info', 'profile updated', { userId })
  return profile
}
export async function listMembers(deps: UsersDeps) { return (await deps.users.listUsers(deps.db)).map(toMember) }
