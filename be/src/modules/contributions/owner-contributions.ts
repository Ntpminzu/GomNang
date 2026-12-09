import { createHash } from 'node:crypto'
import sharp from 'sharp'
import express, { type RequestHandler } from 'express'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { RECEIPT_MAX_BYTES, sniffReceiptType } from '@gomnang/domain/files.ts'
import { publicBillName } from '@gomnang/domain/money.ts'
import { isPublicProject } from '@gomnang/domain/public-projects.ts'
import { canRecordOwnContribution, canViewProject, requireProjectUser } from '@gomnang/domain/rules.ts'
import type { ProjectRow, UserRow } from '@gomnang/domain/types.ts'
import { HttpError, ensure } from '../../common/errors/http-error.ts'
import { sendInlineFile } from '../../common/send-inline-file.ts'
import { idOf, parseBody } from '../../common/middleware/validation.ts'
import { contributions, ownerContributionProofs } from '../../infrastructure/database/schema.ts'
import { currentUser } from '../auth/auth.middleware.ts'
import { moneyTotalOutOfRange, projectNotFound } from './contributions.service.ts'
import { findOwnerMoneyProof, ownerMoneyProofBytes } from './money-history.repository.ts'
import { fitsMoneyConfirmationTotal } from './money-contributions.repository.ts'
import type { ContributionsDeps } from './contributions.types.ts'

const metadata = z.strictObject({
  needItemId: z.uuid(), quantity: z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().positive()),
  idempotencyKey: z.uuid(),
})

function assertOwner(project: ProjectRow | null, user: UserRow): asserts project is ProjectRow {
  if (!project || !canViewProject(project, user)) throw projectNotFound()
  ensure(requireProjectUser(user))
  if (project.coordinatorId !== user.id) throw new HttpError(403, 'NOT_COORDINATOR', 'Chỉ chủ dự án được ghi khoản tự đóng góp.')
}

export const authorizeOwner = (deps: ContributionsDeps): RequestHandler => async (_req, res, next) => {
  assertOwner(await deps.projects.findProject(deps.db, idOf(res)), currentUser(res))
  next()
}

const raw = express.raw({ type: () => true, limit: RECEIPT_MAX_BYTES })
export const readOwnerProof: RequestHandler = (req, res, next) => raw(req, res, (error?: { type?: string }) =>
  next(error?.type === 'entity.too.large' ? new HttpError(413, 'FILE_TOO_LARGE', 'Ảnh vượt quá 3 MiB.') : error))

export const recordOwnContribution = (deps: ContributionsDeps): RequestHandler => async (req, res) => {
  const projectId = idOf(res)
  const user = currentUser(res)
  const input = parseBody(metadata, { ...req.query, idempotencyKey: req.get('Idempotency-Key') })
  if (req.body != null && !Buffer.isBuffer(req.body)) throw new HttpError(415, 'UNSUPPORTED_FILE_TYPE', 'Body chỉ nhận byte ảnh.')
  const bytes: Buffer | null = req.body?.length ? req.body : null
  const mime = bytes && sniffReceiptType(bytes)
  if (bytes && (!mime || mime === 'application/pdf')) throw new HttpError(415, 'UNSUPPORTED_FILE_TYPE', 'Chọn ảnh JPEG, PNG hoặc WebP.')
  if (bytes) {
    try {
      await sharp(bytes, { failOn: 'error' }).resize(1, 1, { fit: 'fill' }).raw().toBuffer()
    } catch {
      throw new HttpError(415, 'UNSUPPORTED_FILE_TYPE', 'Ảnh chứng từ bị hỏng hoặc không đọc được.')
    }
  }
  const digest = bytes && createHash('sha256').update(bytes).digest('hex')
  const result = await deps.db.transaction(async (tx) => {
    const project = await deps.projects.findProject(tx, projectId, { lock: true })
    assertOwner(project, user)
    const [prior] = await tx.select({ id: contributions.id, need: contributions.needItemId, quantity: contributions.quantity, digest: ownerContributionProofs.digest })
      .from(contributions).leftJoin(ownerContributionProofs, eq(ownerContributionProofs.contributionId, contributions.id))
      .where(and(eq(contributions.projectId, projectId), eq(contributions.contributorId, user.id), eq(contributions.ownerDeclarationKey, input.idempotencyKey)))
    if (prior) {
      if (prior.need !== input.needItemId.toLowerCase() || prior.quantity !== input.quantity || prior.digest !== digest)
        throw new HttpError(409, 'IDEMPOTENCY_CONFLICT', 'Khóa này đã được dùng cho nội dung khác.')
      return { id: prior.id, created: false }
    }
    const locked = await deps.contributions.lockNeedWithTotals(tx, input.needItemId, project.id)
    if (!locked || locked.need.projectId !== project.id) throw new HttpError(404, 'NEED_NOT_FOUND', 'Không tìm thấy hạng mục trong dự án.')
    ensure(canRecordOwnContribution(project, locked.totals, input.quantity, user))
    if (locked.need.kind === 'money') {
      if (!bytes) throw new HttpError(422, 'PROOF_REQUIRED', 'Khoản tiền tự góp cần ảnh chứng từ.')
      if (!(await fitsMoneyConfirmationTotal(tx, { projectId: project.id, needItemId: locked.need.id, amountVnd: input.quantity })))
        throw moneyTotalOutOfRange()
    }
    const [row] = await tx.insert(contributions).values({
      projectId: project.id, contributorId: user.id, needItemId: locked.need.id,
      quantity: input.quantity, ownerDeclarationKey: input.idempotencyKey, status: 'confirmed',
    }).returning({ id: contributions.id })
    if (bytes && mime && digest) await tx.insert(ownerContributionProofs).values({ contributionId: row.id, data: bytes, mime, digest })
    await deps.audit.appendAudit(tx, { projectId: project.id, entityType: 'contribution', entityId: row.id,
      actorId: user.id, fromState: null, toState: 'confirmed', reason: 'Chủ dự án tự đóng góp' })
    return { id: row.id, created: true }
  })
  if (result.created) deps.events?.publish(projectId)
  const detail = await deps.projects.loadDetail(deps.db, projectId)
  res.status(result.created ? 201 : 200).json(detail?.contributions.find((row) => row.id === result.id))
}

export const readPublicOwnerProof = (deps: ContributionsDeps): RequestHandler => async (_req, res) => {
  const id = idOf(res)
  const file = await deps.db.transaction(async (tx) => {
    const proof = await findOwnerMoneyProof(tx, id)
    if (!proof) return null
    const project = await deps.projects.findProject(tx, proof.projectId)
    if (!project || !isPublicProject(project)) return null
    const data = await ownerMoneyProofBytes(tx, id)
    return data && { mime: proof.mime, name: publicBillName(proof.mime), data }
  }, { isolationLevel: 'repeatable read' })
  if (!file) throw new HttpError(404, 'FILE_NOT_FOUND', 'Không tìm thấy file, hoặc bạn không có quyền xem.')
  sendInlineFile(res, file)
}
