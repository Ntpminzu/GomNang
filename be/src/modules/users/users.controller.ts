import type { RequestHandler } from 'express'
import type { UsersDeps } from './users.types.ts'
import { listMembers, updateMyProfile } from './users.service.ts'
import { currentUser } from '../auth/auth.middleware.ts'
import { inputOf } from '../../common/middleware/validation.ts'
import type { UpdateProfileInput } from '@gomnang/domain/types.ts'

export const updateMyProfileController = (deps: UsersDeps): RequestHandler => async (_req, res) => {
  res.set('Cache-Control', 'no-store')
  res.json(await updateMyProfile(deps, currentUser(res).id, inputOf<UpdateProfileInput>(res)))
}
export const listMembersController = (deps: UsersDeps): RequestHandler => async (_req, res) => { res.json(await listMembers(deps)) }
