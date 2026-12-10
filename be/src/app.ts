import express from 'express'
import type { AppDeps } from './common/types/dependencies.ts'
import { requestLog } from './common/middleware/request-log.ts'
import { errorHandler, notFound } from './common/middleware/error-handler.ts'
import { healthRoutes } from './health/health.route.ts'
import { authRoutes } from './modules/auth/auth.route.ts'
import { optionalAuth, requireAuth } from './modules/auth/auth.middleware.ts'
import { usersRoutes } from './modules/users/users.route.ts'
import { projectsRoutes } from './modules/projects/projects.route.ts'
import { projectLocationRoutes } from './modules/projects/project-locations.route.ts'
import { verificationRoutes } from './modules/verification/verification.route.ts'
import { contributionsRoutes } from './modules/contributions/contributions.route.ts'
import { agentRoutes, chatRoutes } from './modules/chat/chat.route.ts'
import { agentGuardScope, createReadTools } from './modules/chat/chat.tools.ts'
import { createActionTools } from './modules/chat/agent-actions.service.ts'
import { createVerifierTools } from './modules/chat/agent-verifier.ts'
import { reviewProjectInTransaction } from './modules/verification/verification.service.ts'
import { transparencyRoutes } from './modules/transparency/transparency.route.ts'
import { dashboardRoutes } from './modules/dashboard/dashboard.route.ts'
import * as users from './modules/users/users.repository.ts'
import * as projects from './modules/projects/projects.repository.ts'
import * as verification from './modules/verification/verification.repository.ts'
import * as contributions from './modules/contributions/contributions.repository.ts'
import * as transparency from './modules/transparency/transparency.repository.ts'
import * as dashboard from './modules/dashboard/dashboard.repository.ts'
import * as audit from './infrastructure/audit/audit.repository.ts'
import * as authRepository from './modules/auth/auth.repository.ts'
import * as admin from './modules/admin/admin.repository.ts'
import { reportRoutes } from './modules/admin/admin.reports.ts'
import { adminRoutes } from './modules/admin/admin.route.ts'
import { OAuthStateStore } from './modules/auth/auth.oauth-state.ts'
import { createContributionEvents } from './modules/contributions/contributions.events.ts'
import { projectChangeRoutes } from './modules/projects/project-changes.route.ts'
import { moneyContributionRoutes } from './modules/contributions/money-contributions.route.ts'

/** Composition root: routes receive explicit dependencies; services never import one another. */
export function createApp(deps: AppDeps) {
  const app = express()
  const events = createContributionEvents()
  const authDeps = { ...deps, auth: authRepository, oauthState: new OAuthStateStore() }
  const auth = requireAuth(authDeps)
  const guest = optionalAuth(authDeps)
  const chatDb = deps.chatDb ?? deps.db
  app.disable('x-powered-by')
  app.use(requestLog)
  app.use(express.json({ limit: '100kb' }))
  // Các nguồn phụ thuộc quyền dự án phải kiểm lại mỗi lần đọc sau ẩn/khôi phục.
  app.use(['/api/projects', '/api/files', '/api/owner-contributions', '/api/users', '/api/me', '/api/verification-queue'], (_req, res, next) => {
    res.set('Cache-Control', 'no-store'); next()
  })
  app.use(healthRoutes(deps))
  app.use(authRoutes(authDeps))
  app.use(adminRoutes({ ...authDeps, admin, projects, events }, auth))
  app.use(reportRoutes({ ...authDeps, admin, projects, events }, auth))
  app.use(usersRoutes({ ...deps, users, dashboard }, auth))
  app.use(projectsRoutes({ ...deps, users, projects, audit, verification, events }, auth, guest))
  app.use(projectLocationRoutes())
  app.use(projectChangeRoutes({ ...deps, users, projects, audit, events }, auth))
  app.use(verificationRoutes({ ...deps, users, projects, verification, audit }, auth, guest))
  app.use(contributionsRoutes({ ...deps, projects, contributions, audit, events }, auth, authDeps))
  app.use(moneyContributionRoutes({ ...deps, projects, contributions, audit, events }, auth))
  app.use(transparencyRoutes({ ...deps, projects, transparency, audit }, auth, guest))
  app.use(dashboardRoutes({ ...deps, users, dashboard }, auth))
  app.use(chatRoutes({ db: chatDb, model: deps.chatModel, embedder: deps.chatEmbedder, guard: deps.chatGuard }, guest))
  const verificationDeps = { ...deps, projects, users, verification, audit }
  const agentActions = { db: deps.db, projects, contributions, audit, events, review: reviewProjectInTransaction.bind(null, verificationDeps) }
  app.use(agentRoutes(deps.agent, {
    guard: deps.chatGuard, chatDb,
    guardScope: (input, actor) => agentGuardScope(deps.db, input, actor),
    tools: deps.agent ? {
      ...createReadTools({ db: deps.db, chatDb, embedder: deps.chatEmbedder, today: deps.today }),
      ...createActionTools(agentActions),
      ...createVerifierTools(verificationDeps),
    } : {},
  }, guest, auth, agentActions))
  app.use(notFound)
  app.use(errorHandler)
  return app
}
