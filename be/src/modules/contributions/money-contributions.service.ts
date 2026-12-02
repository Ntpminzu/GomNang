import { createHash } from 'node:crypto'
import { canPledgeForProject, canViewProject, requireProjectUser } from '@gomnang/domain/rules.ts'
import { canWithdrawMoney, isMoneyReconciliationStatus, MAX_RESUBMITS, OVER_RESUBMIT_REASON } from '@gomnang/domain/money.ts'
import type { MoneyContributionStatus } from '@gomnang/domain/money-contributions.ts'
import { isMoneyNeedOpen, isProjectOpenForMoney } from '@gomnang/domain/money-transfer.ts'
import { PUBLIC_PROJECT_STATUSES, type ProjectRow, type UserRow } from '@gomnang/domain/types.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { HttpError, ensure } from '../../common/errors/http-error.ts'
import { insertFile } from '../transparency/transparency.repository.ts'
import type { ContributionsDeps } from './contributions.types.ts'
import { moneyTotalOutOfRange, projectNotFound } from './contributions.service.ts'
import { parseMoneyAction, parseMoneyQueueStatuses, type parseMoneyMetadata, type parseResubmitMetadata } from './money-contributions.schema.ts'
import { imagePixels, invalidPublicImage, type MoneyProofUpload, type preparePublicImage } from './money-contributions.upload.ts'
import { discardMoneyDraft, originalImages, publishMoneyDraft, readMoneyHistory, recordMoneyDraft } from './money-history.repository.ts'
import { findExistingDeclaration, findMoneyContribution, firstReceipt, fitsMoneyConfirmationTotal, insertDeclaration, insertProof, latestProofNumber, listMoneyForDonor, listMoneyForOwner, setMoneyAction, setMoneyConfirmed } from './money-contributions.repository.ts'

const acceptingError = () => new HttpError(409, 'PROJECT_NOT_ACCEPTING', 'Hiện không thể tiếp nhận khoản khai báo.')
const moneyNotFound = () => new HttpError(404, 'MONEY_CONTRIBUTION_NOT_FOUND', 'Không tìm thấy khoản tiền.')
const notSubmitted = () => new HttpError(409, 'MONEY_CONTRIBUTION_NOT_SUBMITTED', 'Khoản tiền không còn ở trạng thái Chờ xác nhận.')
const invalidTransition = () => new HttpError(409, 'INVALID_TRANSITION', 'Khoản tiền không còn ở trạng thái phù hợp.')
const notReconciliable = () => new HttpError(409, 'PROJECT_NOT_RECONCILABLE', 'Dự án hiện không cho xác nhận khoản tiền.')
type MoneyRow = NonNullable<Awaited<ReturnType<typeof findMoneyContribution>>>

export async function listProjectMoney(deps: ContributionsDeps, projectId: string, actor: UserRow, status: unknown) {
  return deps.db.transaction(async (tx) => {
    const project = await deps.projects.findProject(tx, projectId)
    if (!project || actor.role !== 'user' || actor.id !== project.coordinatorId || !PUBLIC_PROJECT_STATUSES.includes(project.status))
      throw projectNotFound()
    return listMoneyForOwner(tx, project.id, parseMoneyQueueStatuses(status))
  }, { isolationLevel: 'repeatable read' })
}

export function listMyMoney(deps: ContributionsDeps, actor: UserRow) {
  ensure(requireProjectUser(actor))
  return deps.db.transaction((tx) => listMoneyForDonor(tx, actor.id), { isolationLevel: 'repeatable read' })
}

export function listMoneyHistory(deps: ContributionsDeps, projectId: string) {
  return deps.db.transaction(async (tx) => {
    const project = await deps.projects.findProject(tx, projectId)
    if (!project || project.hiddenAt || !PUBLIC_PROJECT_STATUSES.includes(project.status)) throw projectNotFound()
    return readMoneyHistory(tx, project.id)
  }, { isolationLevel: 'repeatable read' })
}

async function loadMoney(deps: ContributionsDeps, exec: Exec, id: string, lock = false) {
  const initial = await findMoneyContribution(exec, id)
  if (!initial) throw moneyNotFound()
  const project = await deps.projects.findProject(exec, initial.projectId, { lock })
  const row = lock ? await findMoneyContribution(exec, id) : initial
  if (!project || !row || row.projectId !== project.id) throw moneyNotFound()
  return { project, row }
}

function assertOwnerCanConfirm(project: ProjectRow, row: MoneyRow, actor: UserRow) {
  if (actor.id !== project.coordinatorId && actor.id !== row.contributorId) throw moneyNotFound()
  ensure(requireProjectUser(actor))
  if (actor.id === row.contributorId) throw new HttpError(403, 'SELF_CONFIRMATION', 'Bạn không thể tự xác nhận khoản mình gửi.')
  if (row.status !== 'submitted') throw notSubmitted()
  if (!isMoneyReconciliationStatus(project.status)) throw notReconciliable()
}

export async function authorizePublicImage(deps: ContributionsDeps, id: string, actor: UserRow) {
  const { project, row } = await loadMoney(deps, deps.db, id)
  assertOwnerCanConfirm(project, row, actor)
}

export async function storePublicImage(deps: ContributionsDeps, id: string, actor: UserRow,
  image: Awaited<ReturnType<typeof preparePublicImage>>) {
  return deps.db.transaction(async (tx) => {
    const { project, row } = await loadMoney(deps, tx, id, true)
    assertOwnerCanConfirm(project, row, actor)
    for (const original of await originalImages(tx, row.id)) {
      if (image.source.equals(original.bytes)) throw invalidPublicImage()
      // Some old uploads passed MIME sniffing but cannot be decoded as pixels.
      const pixels = await imagePixels(original.bytes).catch(() => null)
      if (pixels && pixels.info.width === image.pixels.info.width && pixels.info.height === image.pixels.info.height &&
        pixels.data.equals(image.pixels.data)) throw invalidPublicImage()
    }
    await discardMoneyDraft(tx, row.id)
    const file = await insertFile(tx, { projectId: project.id, uploadedBy: actor.id, name: 'chung-tu-da-che.jpg', mime: 'image/jpeg',
      size: image.bytes.length, data: image.bytes, purpose: 'money_proof_redacted' })
    await recordMoneyDraft(tx, { contributionId: row.id, projectId: project.id, fileId: file.id })
    return file
  })
}

function assertResubmit(project: ProjectRow, row: MoneyRow, actor: UserRow) {
  if (actor.id !== row.contributorId) throw moneyNotFound()
  ensure(requireProjectUser(actor))
  if (row.status !== 'needs_info') throw invalidTransition()
  if (!isProjectOpenForMoney(project.status, !!project.hiddenAt)) throw acceptingError()
}

export async function authorizeResubmit(deps: ContributionsDeps, id: string, actor: UserRow) {
  const { project, row } = await loadMoney(deps, deps.db, id)
  assertResubmit(project, row, actor)
}

export async function resubmitMoney(deps: ContributionsDeps, id: string, actor: UserRow,
  metadata: ReturnType<typeof parseResubmitMetadata>, proof: MoneyProofUpload) {
  const result = await deps.db.transaction(async (tx) => {
    const { project, row } = await loadMoney(deps, tx, id, true)
    assertResubmit(project, row, actor)
    const latest = await latestProofNumber(tx, row.id)
    if (latest - 1 >= MAX_RESUBMITS)
      return changeMoney(deps, tx, row, actor, 'rejected', OVER_RESUBMIT_REASON, false)
    const file = await insertFile(tx, { projectId: project.id, uploadedBy: actor.id, mime: proof.mime, name: proof.name,
      size: proof.bytes.length, data: proof.bytes, purpose: 'money_proof_original' })
    await insertProof(tx, { projectId: project.id, contributionId: row.id, submissionNo: latest + 1, originalFileId: file.id,
      sha256: createHash('sha256').update(proof.bytes).digest('hex'), ...metadata, submittedAt: new Date() })
    return changeMoney(deps, tx, row, actor, 'submitted', null, false)
  })
  deps.events?.publish(result.projectId, { kind: 'money-queue-changed' })
  return result
}

export async function actOnMoney(deps: ContributionsDeps, id: string, actor: UserRow, input: unknown) {
  const result = await deps.db.transaction(async (tx) => {
    const { project, row } = await loadMoney(deps, tx, id, true)
    const ownsProject = actor.id === project.coordinatorId
    const ownsContribution = actor.id === row.contributorId
    if (!ownsProject && !ownsContribution) throw moneyNotFound()
    ensure(requireProjectUser(actor))
    const action = parseMoneyAction(input)
    if (action.action === 'withdraw') {
      if (!ownsContribution) throw moneyNotFound()
      if (!canWithdrawMoney(row.status)) throw invalidTransition()
      return changeMoney(deps, tx, row, actor, 'withdrawn', null, false)
    }
    if (action.action === 'confirm') {
      assertOwnerCanConfirm(project, row, actor)
      const locked = await deps.contributions.lockNeedWithTotals(tx, row.needItemId, project.id)
      if (!locked || locked.need.kind !== 'money' || locked.need.unit !== 'VND') throw notReconciliable()
      if (!(await fitsMoneyConfirmationTotal(tx, row))) throw moneyTotalOutOfRange()
      if (action.publicImageFileId && !(await publishMoneyDraft(tx, row.id, action.publicImageFileId, actor.id))) throw invalidPublicImage()
      return changeMoney(deps, tx, row, actor, 'confirmed', null, true)
    }
    if (!ownsProject || ownsContribution)
      throw new HttpError(403, 'NOT_COORDINATOR', 'Chỉ chủ dự án được xử lý khoản của người khác.')
    if (row.status !== 'submitted') throw invalidTransition()
    if (action.action === 'request_info') {
      if (!isProjectOpenForMoney(project.status, !!project.hiddenAt)) throw acceptingError()
      return changeMoney(deps, tx, row, actor, 'needs_info', action.reason, true)
    }
    if (!isMoneyReconciliationStatus(project.status)) throw notReconciliable()
    return changeMoney(deps, tx, row, actor, 'rejected', action.reason, true)
  })
  deps.events?.publish(result.projectId, { kind: result.status === 'confirmed' ? 'changed' : 'money-queue-changed' })
  return result
}

async function changeMoney(deps: ContributionsDeps, tx: Exec, row: MoneyRow, actor: UserRow,
  status: MoneyContributionStatus, reason: string | null, ownerView: boolean) {
  const changed = status === 'confirmed' ? await setMoneyConfirmed(tx, row.id, row.projectId, actor.id)
    : await setMoneyAction(tx, row, status, reason)
  if (!changed) throw status === 'confirmed' ? notSubmitted() : invalidTransition()
  if (row.status === 'submitted') await discardMoneyDraft(tx, row.id)
  await deps.audit.appendAudit(tx, { projectId: row.projectId, entityType: 'contribution', entityId: row.id,
    fromState: row.status, toState: status, actorId: actor.id, reason })
  const [item] = ownerView ? await listMoneyForOwner(tx, row.projectId, [status], row.id)
    : await listMoneyForDonor(tx, actor.id, row.id)
  if (!item) throw new Error('Updated contribution could not be read in its transaction')
  return item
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
    await insertProof(tx, {
      projectId, contributionId: declaration.id, submissionNo: 1, originalFileId: file.id, sha256,
      transactionCode: transactionCode ?? null, transferTime, submittedAt: declaration.submittedAt,
    })
    return firstReceipt(declaration)
  })
}
