import { createHash } from 'node:crypto'
import { canPledgeForProject, canViewProject, requireProjectUser } from '@gomnang/domain/rules.ts'
import { isMoneyReconciliationStatus } from '@gomnang/domain/money.ts'
import { isMoneyNeedOpen, isProjectOpenForMoney } from '@gomnang/domain/money-transfer.ts'
import { PUBLIC_PROJECT_STATUSES, type UserRow } from '@gomnang/domain/types.ts'
import { HttpError, ensure } from '../../common/errors/http-error.ts'
import { insertFile } from '../transparency/transparency.repository.ts'
import type { ContributionsDeps } from './contributions.types.ts'
import { moneyTotalOutOfRange, projectNotFound } from './contributions.service.ts'
import { parseConfirmMoney, parseMoneyQueueStatuses, type parseMoneyMetadata } from './money-contributions.schema.ts'
import type { MoneyProofUpload } from './money-contributions.upload.ts'
import { findExistingDeclaration, findMoneyContribution, firstReceipt, fitsMoneyConfirmationTotal, insertDeclaration, insertFirstProof, listMoneyForOwner, setMoneyConfirmed } from './money-contributions.repository.ts'

const acceptingError = () => new HttpError(409, 'PROJECT_NOT_ACCEPTING', 'Hiện không thể tiếp nhận khoản khai báo.')
const moneyNotFound = () => new HttpError(404, 'MONEY_CONTRIBUTION_NOT_FOUND', 'Không tìm thấy khoản tiền.')
const notSubmitted = () => new HttpError(409, 'MONEY_CONTRIBUTION_NOT_SUBMITTED', 'Khoản tiền không còn ở trạng thái Chờ xác nhận.')

export async function listProjectMoney(deps: ContributionsDeps, projectId: string, actor: UserRow, status: unknown) {
  return deps.db.transaction(async (tx) => {
    const project = await deps.projects.findProject(tx, projectId)
    if (!project || actor.role !== 'user' || actor.id !== project.coordinatorId || !PUBLIC_PROJECT_STATUSES.includes(project.status))
      throw projectNotFound()
    return listMoneyForOwner(tx, project.id, parseMoneyQueueStatuses(status))
  }, { isolationLevel: 'repeatable read' })
}

export async function confirmMoneyContribution(deps: ContributionsDeps, id: string, actor: UserRow, input: unknown) {
  const result = await deps.db.transaction(async (tx) => {
    const initial = await findMoneyContribution(tx, id)
    if (!initial) throw moneyNotFound()
    const project = await deps.projects.findProject(tx, initial.projectId, { lock: true })
    const row = await findMoneyContribution(tx, id)
    if (!project || !row || row.projectId !== project.id || (actor.id !== project.coordinatorId && actor.id !== row.contributorId))
      throw moneyNotFound()
    ensure(requireProjectUser(actor))
    if (actor.id === row.contributorId) throw new HttpError(403, 'SELF_CONFIRMATION', 'Bạn không thể tự xác nhận khoản mình gửi.')
    parseConfirmMoney(input)
    if (row.status !== 'submitted') throw notSubmitted()
    if (!isMoneyReconciliationStatus(project.status))
      throw new HttpError(409, 'PROJECT_NOT_RECONCILABLE', 'Dự án hiện không cho xác nhận khoản tiền.')

    const locked = await deps.contributions.lockNeedWithTotals(tx, row.needItemId, project.id)
    if (!locked || locked.need.kind !== 'money' || locked.need.unit !== 'VND')
      throw new HttpError(409, 'PROJECT_NOT_RECONCILABLE', 'Hạng mục của khoản tiền hiện không thể đối soát.')
    if (!(await fitsMoneyConfirmationTotal(tx, row))) throw moneyTotalOutOfRange()
    if (!(await setMoneyConfirmed(tx, row.id, project.id, actor.id))) throw notSubmitted()
    await deps.audit.appendAudit(tx, { projectId: project.id, entityType: 'contribution', entityId: row.id,
      fromState: 'submitted', toState: 'confirmed', actorId: actor.id, reason: null })
    const [item] = await listMoneyForOwner(tx, project.id, ['confirmed'], row.id)
    if (!item) throw new Error('Confirmed contribution could not be read in its transaction')
    return item
  })
  deps.events?.publish(result.projectId)
  return result
}

export async function declareMoneyContribution(deps: ContributionsDeps, projectId: string, actor: UserRow, key: string,
  metadata: ReturnType<typeof parseMoneyMetadata>, proof: MoneyProofUpload) {
  const { needItemId, amountVnd, anonymous, transactionCode, transferTime } = metadata
  const sha256 = createHash('sha256').update(proof.bytes).digest('hex')
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([needItemId, amountVnd, anonymous, transactionCode ?? null, transferTime, sha256]))
    .digest('hex')

  return deps.db.transaction(async (tx) => {
    const project = await deps.projects.findProject(tx, projectId, { lock: true })
    if (!project || !canViewProject(project, actor)) throw projectNotFound()
    ensure(canPledgeForProject(project, actor))
    if (project.hiddenAt) throw acceptingError()

    const existing = await findExistingDeclaration(tx, projectId, actor.id, key)
    if (existing) {
      if (existing.requestFingerprint !== fingerprint) throw new HttpError(409, 'IDEMPOTENCY_KEY_REUSED', 'Lượt gửi này có dữ liệu khác lần gửi trước.')
      return firstReceipt(existing)
    }
    if (!isProjectOpenForMoney(project.status, false)) throw acceptingError()
    const current = await deps.contributions.lockNeedWithTotals(tx, needItemId, projectId)
    if (!current) throw new HttpError(404, 'NEED_NOT_FOUND', 'Không tìm thấy hạng mục nhu cầu trong dự án.')
    if (!isMoneyNeedOpen(current.totals)) throw acceptingError()

    const declaration = await insertDeclaration(tx, {
      projectId, needItemId, contributorId: actor.id, amountVnd, anonymous,
      idempotencyKey: key, requestFingerprint: fingerprint,
    })
    const file = await insertFile(tx, { projectId, uploadedBy: actor.id, mime: proof.mime, name: proof.name,
      size: proof.bytes.length, data: proof.bytes, purpose: 'money_proof_original',
    })
    await insertFirstProof(tx, {
      projectId, contributionId: declaration.id, submissionNo: 1, originalFileId: file.id, sha256,
      transactionCode: transactionCode ?? null, transferTime, submittedAt: declaration.submittedAt,
    })
    return firstReceipt(declaration)
  })
}
