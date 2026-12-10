import type { RequestHandler } from 'express'
import { idOf, inputOf } from '../../common/middleware/validation.ts'
import { currentUser, maybeUser } from '../auth/auth.middleware.ts'
import type { ProjectListQuery } from '@gomnang/domain/catalog.ts'
import type { CancelInput, CompleteInput, ProjectWriteInput } from '@gomnang/domain/types.ts'
import * as service from './projects.service.ts'
import type { ProjectDetailDeps, ProjectsDeps } from './projects.types.ts'
import type { ProjectDetailQuery } from './projects.schema.ts'
import { BANKS } from '@gomnang/domain/banks.ts'

export const listBanks: RequestHandler = (_req, res) => {
  res.json({ items: BANKS })
}

export const listProjects = (deps: ProjectsDeps): RequestHandler => async (_req, res) => {
  const result = await service.listProjects(deps, inputOf<ProjectListQuery>(res))
  res.json(result)
}

export const getProject = (deps: ProjectDetailDeps): RequestHandler => async (_req, res) => {
  const id = idOf(res)
  const { view } = inputOf<ProjectDetailQuery>(res)
  if (view !== 'verification' && maybeUser(res)) res.set('Cache-Control', 'private, no-store')
  const result = view === 'verification'
    ? await service.getVerificationDetail(deps, id, currentUser(res))
    : await service.getProject(deps, id, maybeUser(res))
  res.json(result)
}

export const createProject = (deps: ProjectsDeps): RequestHandler => async (_req, res) => {
  const result = await service.createProject(deps, inputOf<ProjectWriteInput>(res), currentUser(res))
  res.status(201).location(`/api/projects/${result!.id}`).json(result)
}

export const updateProject = (deps: ProjectsDeps): RequestHandler => async (_req, res) => {
  const result = await service.updateProject(deps, idOf(res), inputOf<ProjectWriteInput>(res), currentUser(res))
  res.json(result)
}

export const deleteProject = (deps: ProjectsDeps): RequestHandler => async (_req, res) => {
  await service.deleteProject(deps, idOf(res), currentUser(res))
  res.status(204).end()
}

export const startProject = (deps: ProjectsDeps): RequestHandler => async (_req, res) => {
  res.json(await service.startProject(deps, idOf(res), currentUser(res)))
}

export const completeProject = (deps: ProjectsDeps): RequestHandler => async (_req, res) => {
  res.json(await service.completeProject(deps, idOf(res), inputOf<CompleteInput>(res), currentUser(res)))
}

export const cancelProject = (deps: ProjectsDeps): RequestHandler => async (_req, res) => {
  res.json(await service.cancelProject(deps, idOf(res), inputOf<CancelInput>(res), currentUser(res)))
}
