import { assessProject, mergeAiAssessment } from '@gomnang/domain/assess.ts'
import { findBank } from '@gomnang/domain/banks.ts'
import { hasCompleteProjectAddress } from '@gomnang/domain/project-address.ts'
import { canRequestAiAssessment, canSubmitProject, canVerifyProject, canViewProject, canViewSubmissionHistory, validateReviewReason } from '@gomnang/domain/rules.ts'
import type { ProjectRow, ReviewInput, ReviewProjectResult, UserRow } from '@gomnang/domain/types.ts'
import { VERIFICATION_ADDRESS_SCHEMA_VERSION, type VerificationSubmissionHistory } from '@gomnang/domain/verification.ts'
import { HttpError, ensure } from '../../common/errors/http-error.ts'
import { log } from '../../infrastructure/logging/logger.ts'
import { checkProjectRules } from '../projects/projects.validation.ts'
import type { VerificationDeps } from './verification.types.ts'
import { runAiAssessment } from './verification.ai.ts'
import type { AiAssessmentInput } from './verification.schema.ts'
import { saveInitialApprovedPayout } from '../projects/project-payout.repository.ts'
import type { Tx } from '../../infrastructure/database/client.ts'

export const projectNotFound = () => new HttpError(404, 'PROJECT_NOT_FOUND', 'Không tìm thấy dự án.')

async function visibleDetail(deps: VerificationDeps, id: string, user: UserRow) {
  const detail = await deps.projects.loadVisibleDetail(deps.db, id, user)
  if (!detail) throw projectNotFound()
  return detail
}

export async function getQueue(deps: VerificationDeps, user: UserRow) {
  const { db } = deps
    if (user.role !== 'verifier') {
      throw new HttpError(403, 'NOT_VERIFIER', 'Chỉ người xác minh mới xem được hàng chờ xác minh.')
    }
    return (await deps.verification.listQueue(db, user))
}

export async function getSubmissionHistory(deps: VerificationDeps, id: string, user: UserRow): Promise<VerificationSubmissionHistory> {
  return deps.db.transaction(async (tx) => {
    const project = await deps.projects.findProject(tx, id, { lock: true })
    if (!project || !canViewSubmissionHistory(project, user)) throw projectNotFound()
    return deps.verification.loadSubmissionHistory(tx, project)
  })
}

function assertVerificationTarget(project: ProjectRow | null, user: UserRow): asserts project is ProjectRow {
  if (!project) throw projectNotFound()
  if (user.role === 'verifier') {
    // Với nháp đã trả, luật xác minh trả lỗi trạng thái. Đường GET vẫn kiểm quyền đọc riêng.
    if (project.hiddenAt || (project.status === 'draft' && !project.rejectionReason?.trim())) throw projectNotFound()
    return
  }
  if (!canViewProject(project, user)) throw projectNotFound()
}

function ensureSameSubmission(expected: number | null, current: number | null) {
  if (expected !== current) {
    throw new HttpError(409, 'SUBMISSION_CHANGED', 'Hồ sơ đã được nộp lại. Hãy tải lại trước khi xử lý.')
  }
}

export async function submitProject(deps: VerificationDeps, id: string, user: UserRow) {
  const { db } = deps

    const verdict = await db.transaction(async (tx) => {
      const project = await deps.projects.findProject(tx, id, { lock: true })
      if (!project || !canViewProject(project, user)) throw projectNotFound()
      ensure(canSubmitProject(project, user))

      // Kiểm lại quy tắc cứng trên dữ liệu đã lưu: ngày bắt đầu có thể đã trôi vào quá khứ kể từ lúc tạo.
      const input = await deps.projects.loadProjectInput(tx, project)
      if (!hasCompleteProjectAddress(input.address))
        throw new HttpError(422, 'VALIDATION_FAILED', 'Dữ liệu dự án chưa hợp lệ.', {
          address: 'Hãy bổ sung địa chỉ trước khi gửi xác minh.',
        })
      const { needs } = await deps.projects.loadChildren(tx, [id])
      const unitErrors: Record<string, string> = {}
      needs.forEach((need, index) => {
        if (need.kind === 'money' && (need.moneyUnitReviewRequired || need.unit !== 'VND'))
          unitErrors[`needItems.${index}.unit`] = 'Cần cập nhật đơn vị tiền về VND trước khi gửi xác minh.'
      })
      if (Object.keys(unitErrors).length > 0)
        throw new HttpError(422, 'VALIDATION_FAILED', 'Dữ liệu dự án chưa hợp lệ.', unitErrors)
      checkProjectRules(deps.today(), input, project.coordinatorId)

      const assessment = assessProject(input, await deps.projects.activeProjectNames(tx, id))
      await deps.verification.insertSubmission(tx, {
        projectId: id,
        submittedBy: user.id,
        schemaVersion: VERIFICATION_ADDRESS_SCHEMA_VERSION,
        snapshot: {
          ...input,
          treasurerId: input.treasurerId ?? null,
          payout: input.payout ?? null,
          bankName: input.payout ? findBank(input.payout.bankCode)?.name ?? null : null,
          needItems: needs.map((need) => ({
            id: need.id, position: need.position, label: need.label, unit: need.unit,
            kind: need.kind, targetQty: need.targetQty, shift: need.shift,
          })),
        },
        ruleAssessment: assessment,
      })
      await deps.verification.insertAssessment(tx, id, assessment)
      await deps.projects.setProjectStatus(tx, id, 'pending_verification', null)
      await deps.audit.appendAudit(tx, {
        projectId: id,
        entityType: 'project',
        entityId: id,
        fromState: 'draft',
        toState: 'pending_verification',
        actorId: user.id,
        reason: null,
      })
      return assessment.verdict
    })

    log('info', 'project submitted', { projectId: id, userId: user.id, verdict })
    return visibleDetail(deps, id, user)
}

export async function reviewProject(deps: VerificationDeps, id: string, input: ReviewInput, user: UserRow): Promise<ReviewProjectResult> {
  const to = await deps.db.transaction(tx => reviewProjectInTransaction(deps, tx, id, input, user))
  log('info', 'project reviewed', { projectId: id, userId: user.id, decision: input.decision, status: to })
  if (to === 'draft') return { id, status: 'draft', accessLost: true }
  return visibleDetail(deps, id, user)
}

export async function reviewProjectInTransaction(deps: VerificationDeps, tx: Tx, id: string, input: ReviewInput, user: UserRow) {
  const project = await deps.projects.findProject(tx, id, { lock: true })
  assertVerificationTarget(project, user)
  ensure(canVerifyProject(project, user))
  const submissionNo = await deps.verification.findLatestSubmissionNo(tx, project.id)
  ensureSameSubmission(input.expectedSubmissionNo, submissionNo)
  ensure(validateReviewReason(input))

  const next = input.decision === 'approve' ? 'published' : 'draft'
  const reason = input.reason?.trim() || null
  const decision = await deps.verification.insertDecision(tx, { projectId: project.id, submissionNo, decision: input.decision, reason, reviewedBy: user.id })
  if (next === 'published') await saveInitialApprovedPayout(tx, id, submissionNo, decision.id, project.payout, decision.reviewedAt)
  await deps.projects.setProjectStatus(tx, id, next, input.decision === 'reject' ? reason : null)
  await deps.audit.appendAudit(tx, {
    projectId: id,
    entityType: 'project',
    entityId: id,
    fromState: 'pending_verification',
    toState: next,
    actorId: user.id,
    reason,
  })
  return next
}

/**
 * Năng lực AI thứ hai — structured output: AI đọc hồ sơ, trả JSON đúng schema, app gộp với kết quả quy tắc
 * (AI chỉ nâng được mức cảnh báo) rồi lưu thành đánh giá mới để người xác minh đọc. AI không đổi trạng thái dự án.
 */
export async function requestAiAssessment(deps: VerificationDeps, id: string, input: AiAssessmentInput, user: UserRow) {
  const { db } = deps
  const { name, client } = deps.chatModel
  const { projectInput, activeProjectNames, currentSubmissionNo, model } = await db.transaction(async (tx) => {
    const project = await deps.projects.findProject(tx, id, { lock: true })
    assertVerificationTarget(project, user)
    ensure(canRequestAiAssessment(project, user))
    const currentSubmissionNo = await deps.verification.findLatestSubmissionNo(tx, project.id)
    ensureSameSubmission(input.expectedSubmissionNo, currentSubmissionNo)
    if (!client) throw new HttpError(503, 'AI_MODEL_UNAVAILABLE', 'Model này chưa được cấu hình trên máy chủ. Kết quả kiểm theo quy tắc vẫn dùng được.')
    return {
      projectInput: await deps.projects.loadProjectInput(tx, project),
      activeProjectNames: await deps.projects.activeProjectNames(tx, project.id),
      currentSubmissionNo,
      model: client,
    }
  })
  const rules = assessProject(projectInput, activeProjectNames)
  // Gọi model NGOÀI transaction: có thể mất cả phút, không giữ khoá dòng trong lúc chờ.
  const run = await runAiAssessment(model, projectInput, rules, {
    modelName: name,
    record: (entry) => deps.verification.insertAiRequest(db, { ...entry, feature: 'assessment', projectId: id, userId: user.id }),
  })
  const merged = mergeAiAssessment(rules, run.result)

  await db.transaction(async (tx) => {
    // Trong lúc chờ AI, dự án có thể đã được duyệt hoặc trả lại: kiểm lại trước khi ghi.
    const current = await deps.projects.findProject(tx, id, { lock: true })
    assertVerificationTarget(current, user)
    ensure(canRequestAiAssessment(current, user))
    ensureSameSubmission(currentSubmissionNo, await deps.verification.findLatestSubmissionNo(tx, current.id))
    await deps.verification.insertAssessment(tx, id, merged, 'ai', run.requestId)
  })
  log('info', 'ai assessment saved', { projectId: id, userId: user.id, verdict: merged.verdict, attempts: run.info.attempts })
  return visibleDetail(deps, id, user)
}
