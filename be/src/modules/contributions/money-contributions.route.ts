import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { HttpError } from '../../common/errors/http-error.ts'
import { idOf, validateId } from '../../common/middleware/validation.ts'
import { currentUser } from '../auth/auth.middleware.ts'
import { canViewProject, requireProjectUser } from '@gomnang/domain/rules.ts'
import { ensure } from '../../common/errors/http-error.ts'
import { projectNotFound } from './contributions.service.ts'
import type { ContributionsDeps } from './contributions.types.ts'
import { parseMoneyMetadata, parseResubmitMetadata } from './money-contributions.schema.ts'
import { actOnMoney, authorizePublicImage, authorizeResubmit, declareMoneyContribution, listMoneyHistory, listMyMoney, listProjectMoney, resubmitMoney, storePublicImage } from './money-contributions.service.ts'
import { preparePublicImage, readMoneyForm, readPublicImage } from './money-contributions.upload.ts'

export function moneyContributionRoutes(deps: ContributionsDeps, auth: RequestHandler) {
  const router = Router()
  const projectId = validateId('PROJECT_NOT_FOUND', 'Không tìm thấy dự án.')
  const moneyId = validateId('MONEY_CONTRIBUTION_NOT_FOUND', 'Không tìm thấy khoản tiền.')
  router.get('/api/projects/:id/money-history', projectId, async (_req, res) => {
    res.set('Cache-Control', 'no-store')
    res.json(await listMoneyHistory(deps, idOf(res)))
  })
  router.post('/api/money-contributions/:id/public-image', auth, moneyId,
    async (_req, res, next) => {
      await authorizePublicImage(deps, idOf(res), currentUser(res))
      next()
    }, readPublicImage, async (req, res) => {
      const image = await preparePublicImage(req)
      res.set('Cache-Control', 'private, no-store')
      res.status(201).json(await storePublicImage(deps, idOf(res), currentUser(res), image))
    })
  router.get('/api/projects/:id/money-contributions', auth, projectId, async (req, res) => {
    res.set('Cache-Control', 'private, no-store')
    res.json(await listProjectMoney(deps, idOf(res), currentUser(res), req.query.status))
  })
  router.patch('/api/money-contributions/:id', auth, moneyId, async (req, res) => {
    res.set('Cache-Control', 'private, no-store')
    res.json(await actOnMoney(deps, idOf(res), currentUser(res), req.body))
  })
  router.get('/api/me/money-contributions', auth, async (_req, res) => {
    res.set('Cache-Control', 'private, no-store')
    res.json(await listMyMoney(deps, currentUser(res)))
  })
  router.post('/api/money-contributions/:id/proofs', auth, moneyId, async (req, res) => {
    const actor = currentUser(res)
    const id = idOf(res)
    await authorizeResubmit(deps, id, actor)
    const { metadata, proof } = await readMoneyForm(req)
    res.set('Cache-Control', 'private, no-store')
    res.json(await resubmitMoney(deps, id, actor, parseResubmitMetadata(metadata), proof))
  })
  router.post('/api/projects/:id/money-contributions', auth, projectId, async (req, res) => {
    const actor = currentUser(res)
    const project = await deps.projects.findProject(deps.db, idOf(res))
    if (!project || !canViewProject(project, actor)) throw projectNotFound()
    ensure(requireProjectUser(actor))
    const key = z.uuid().safeParse(req.get('Idempotency-Key'))
    if (!key.success) throw new HttpError(400, 'BAD_REQUEST', 'Idempotency-Key phải là UUID.')
    const { metadata, proof } = await readMoneyForm(req)
    const result = await declareMoneyContribution(deps, idOf(res), actor, key.data, parseMoneyMetadata(metadata), proof)
    res.status(201).json(result)
  })
  return router
}
