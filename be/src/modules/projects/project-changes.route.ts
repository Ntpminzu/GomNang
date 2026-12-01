import { Router, type RequestHandler } from 'express'
import { idOf, inputOf, validateBody, validateId, validateQuery } from '../../common/middleware/validation.ts'
import { currentUser } from '../auth/auth.middleware.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import type { ProjectsDeps } from './projects.types.ts'
import { changeRequestBody, changeQueueQuery, reviewChangeBody, withdrawChangeBody } from './project-changes.schema.ts'
import { getChangeQueue, readChanges, requestChange, settleChange } from './project-changes.service.ts'
import { z } from 'zod'

export function projectChangeRoutes(deps: ProjectsDeps, auth: RequestHandler) {
  const router = Router()
  const projectPath = '/api/projects/:id/change-requests'
  const changePath = projectPath + '/:requestId'
  const projectId = validateId('PROJECT_NOT_FOUND', 'Không tìm thấy dự án.')
  const changeId: RequestHandler = (req, res, next) => {
    const id = z.uuid().safeParse(req.params.requestId)
    if (!id.success) throw new HttpError(404, 'CHANGE_REQUEST_NOT_FOUND', 'Không tìm thấy đề nghị sửa.')
    res.locals.changeRequestId = id.data
    next()
  }
  router.get('/api/verification-change-requests', auth, validateQuery(changeQueueQuery), async (_req, res) => {
    res.set('Cache-Control', 'no-store').json(await getChangeQueue(deps, currentUser(res)))
  })
  router.post(projectPath, auth, projectId, validateBody(changeRequestBody), async (_req, res) => {
    res.status(201).json(await requestChange(deps, idOf(res), inputOf(res), currentUser(res)))
  })
  router.get(projectPath, auth, projectId, async (_req, res) => {
    res.json(await readChanges(deps, idOf(res), currentUser(res)))
  })
  router.get(changePath, auth, projectId, changeId, async (_req, res) => {
    res.json(await readChanges(deps, idOf(res), currentUser(res), res.locals.changeRequestId))
  })
  router.post(changePath + '/withdraw', auth, projectId, changeId, validateBody(withdrawChangeBody), async (_req, res) => {
    res.json(await settleChange(deps, idOf(res), res.locals.changeRequestId, currentUser(res), null))
  })
  router.post(changePath + '/review', auth, projectId, changeId, validateBody(reviewChangeBody), async (_req, res) => {
    res.json(await settleChange(deps, idOf(res), res.locals.changeRequestId, currentUser(res), inputOf(res)))
  })
  return router
}
