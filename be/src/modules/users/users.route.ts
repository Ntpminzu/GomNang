import { Router, type RequestHandler } from 'express'
import type { UsersDeps } from './users.types.ts'
import { listMembersController, updateMyProfileController } from './users.controller.ts'
import { validateBody } from '../../common/middleware/validation.ts'
import { updateProfileBody } from './users.schema.ts'
export function usersRoutes(deps: UsersDeps, auth: RequestHandler) {
  const router = Router()
  router.get('/api/users', auth, listMembersController(deps))
  router.patch('/api/me/profile', auth, validateBody(updateProfileBody), updateMyProfileController(deps))
  return router
}
