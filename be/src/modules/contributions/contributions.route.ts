import { validateId } from '../../common/middleware/validation.ts'
import { Router, type RequestHandler } from 'express'
import { authorizeOwner, readOwnerProof, readPublicOwnerProof, recordOwnContribution } from './owner-contributions.ts'
import * as controller from './contributions.controller.ts'
import * as middleware from './contributions.middleware.ts'
import type { ContributionsDeps } from './contributions.types.ts'
import type { AuthDeps } from '../auth/auth.types.ts'
export function contributionsRoutes(deps: ContributionsDeps, auth: RequestHandler, authDeps: AuthDeps) {
  const router = Router()
  router.get('/api/owner-contributions/:id/proof',
    validateId('FILE_NOT_FOUND', 'Không tìm thấy file, hoặc bạn không có quyền xem.'), readPublicOwnerProof(deps))
  // The stream registers its listener before authenticate(); no async auth middleware may precede it.
  router.get('/api/projects/:id/contributions/events', middleware.projectId, controller.streamContributionEvents(deps, authDeps))
  router.post('/api/projects/:id/owner-contributions', auth, middleware.projectId, authorizeOwner(deps), readOwnerProof, recordOwnContribution(deps))
  router.post('/api/projects/:id/contributions', auth, middleware.projectId, middleware.commitBodyInput, controller.commitContribution(deps))
  router.post('/api/contributions/:id/transition', auth, middleware.contributionId, middleware.transitionBodyInput, controller.transitionContribution(deps))
  return router
}
