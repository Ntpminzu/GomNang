import type { AgentChatRequest, AgentDecision } from '@gomnang/domain/agent.ts'
import { canVerifyProject, validateReviewReason } from '@gomnang/domain/rules.ts'
import { REVIEW_CHECKLIST } from '@gomnang/domain/verification.ts'
import type { UserRow } from '@gomnang/domain/types.ts'
import { ensure, HttpError } from '../../common/errors/http-error.ts'
import type { Tx } from '../../infrastructure/database/client.ts'
import type { VerificationDeps } from '../verification/verification.types.ts'
import { agentTargetUnavailable, type AgentToolHandlers } from './chat.tools.ts'
import { editsDraft, readSelectedDraft, storeDraft, targetConflict } from './agent-actions.service.ts'
import { inspectSourceText } from './chat.guard.ts'

const contextRequired = () => new HttpError(409, 'AGENT_TARGET_CONFLICT', 'Mở hồ sơ xác minh cần kiểm rồi gửi lại câu hỏi.')
function verificationContext(input: AgentChatRequest) {
  if (input.context?.kind !== 'verification') throw contextRequired()
  return input.context
}

function explicitDecision(text: string): AgentDecision | undefined {
  if (!text.includes('?') && !/(?:có nên|nên không|cân nhắc|đề xuất|hay trả|hay duyệt)/u.test(text)) {
    const request = text.replace(/^(?:(?:tôi (?:chọn|quyết định|muốn)|hãy|chuẩn bị(?: nháp)?|đổi sang) +)+/u, '')
    if (/^(?:duyệt|phê duyệt)(?:[\s.,!:]|$)/u.test(request)) return 'approve'
    if (/^trả (?:lại|hồ sơ)(?:[\s.,!:]|$)/u.test(request)) return 'reject'
  }
}

// Model may receive the current dossier summary, without payout credentials or account data.
const safeText = (value: string) => inspectSourceText(value) ? '[Mở hồ sơ để kiểm tra mục này]' : value

export function createVerifierTools(deps: Pick<VerificationDeps, 'db' | 'projects' | 'verification'>): AgentToolHandlers {
  async function current(tx: Tx, projectId: string, expected: number | null, actor: UserRow | null) {
    if (actor?.role !== 'verifier') throw agentTargetUnavailable()
    const project = await deps.projects.findProject(tx, projectId, { lock: true })
    if (!project || project.hiddenAt || project.status !== 'pending_verification') throw agentTargetUnavailable()
    ensure(canVerifyProject(project, actor))
    const submissionNo = await deps.verification.findLatestSubmissionNo(tx, project.id)
    if (expected !== submissionNo) throw new HttpError(409, 'SUBMISSION_CHANGED', 'Hồ sơ đã được nộp lại. Hãy tải lại trước khi xử lý.')
    return project
  }

  return {
    async getVerificationDossier(_args, input, actor) {
      const { projectId, expectedSubmissionNo } = verificationContext(input)
      const dossier = await deps.db.transaction(async tx => {
        const project = await current(tx, projectId, expectedSubmissionNo, actor)
        const history = await deps.verification.loadSubmissionHistory(tx, project)
        const active = history.items.find(item => item.submissionNo === expectedSubmissionNo)
        const snapshot = active?.snapshot ?? await deps.projects.loadProjectInput(tx, project)
        const detail = await deps.projects.loadVisibleDetail(tx, projectId, actor)
        if (!detail) throw agentTargetUnavailable()
        return {
          projectId, expectedSubmissionNo, submittedAt: active?.submittedAt ?? null,
          name: safeText(snapshot.name), goal: safeText(snapshot.goal), beneficiaryGroup: safeText(snapshot.beneficiaryGroup),
          location: safeText(snapshot.location), startDate: snapshot.startDate, endDate: snapshot.endDate,
          needs: snapshot.needItems.map(item => ({ label: safeText(item.label), kind: item.kind, targetQty: item.targetQty, unit: safeText(item.unit) })),
          checklist: REVIEW_CHECKLIST, assessment: detail.latestAssessment ? {
            verdict: detail.latestAssessment.verdict, signals: detail.latestAssessment.signals.map(signal => ({
              code: signal.code, message: safeText(signal.message),
            })),
          } : null,
        }
      })
      const assessmentLines = dossier.assessment?.signals.map(item => item.message) ?? []
      return {
        data: dossier, count: dossier.checklist.length,
        message: [
          `${dossier.name} · ${dossier.expectedSubmissionNo === null ? 'Hồ sơ cũ chưa có số lần nộp' : `lần nộp ${dossier.expectedSubmissionNo}`}`,
          `Mục tiêu · ${dossier.goal}`, `Nhóm thụ hưởng · ${dossier.beneficiaryGroup}`,
          `Địa điểm · ${dossier.location}`, `Thời gian · ${dossier.startDate} đến ${dossier.endDate}`,
          ...dossier.needs.map(need => `${need.label} · ${need.targetQty} ${need.unit}`), ...assessmentLines,
          'Các mục cần tự kiểm', ...dossier.checklist.map(item => `• ${item}`),
        ].join('\n'),
        verify: async () => { await deps.db.transaction(tx => current(tx, projectId, expectedSubmissionNo, actor)) },
      }
    },
    async prepareReview({ projectId, expectedSubmissionNo, reason }, input, actor, signal) {
      if (actor?.role !== 'verifier') throw agentTargetUnavailable()
      const context = verificationContext(input)
      if (context.projectId !== projectId || context.expectedSubmissionNo !== expectedSubmissionNo) throw targetConflict()
      const selected = input.selectedDraft && editsDraft(input.message) ? await readSelectedDraft(
        deps, input.selectedDraft.id, input.selectedDraft.version, actor,
      ) : undefined
      const text = input.message.normalize('NFC').trim().toLowerCase()
      const inherited = selected?.type === 'review_project' && selected.target.projectId === projectId &&
        selected.target.expectedSubmissionNo === expectedSubmissionNo && /\blý do/u.test(text) && !text.includes('?')
        ? selected.input.decision : undefined
      const decision = explicitDecision(text) ?? context.decision ?? inherited
      if (!decision) throw new HttpError(409, 'AGENT_DECISION_REQUIRED', 'Bạn muốn duyệt hay trả hồ sơ?')
      ensure(validateReviewReason({ decision, reason }))
      const project = await deps.db.transaction(tx => current(tx, projectId, expectedSubmissionNo, actor))
      const draft = await storeDraft(deps, {
        type: 'review_project', target: { projectId, projectName: project.name, expectedSubmissionNo },
        input: { decision, reason: reason?.trim() || undefined },
      }, input, actor, signal)
      return {
        data: { type: draft.type }, draft,
        verify: async () => { await deps.db.transaction(tx => current(tx, projectId, expectedSubmissionNo, actor)) },
      }
    },
  }
}
