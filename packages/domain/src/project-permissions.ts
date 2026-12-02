import { PUBLIC_PROJECT_STATUSES, type ProjectDetailData, type ProjectRow } from './types.ts'
import { canCancelProjectState, canRecordOwnContribution, canCommit, canCompleteProjectState, canDeleteProject, canEditProject, canPostUpdateState,
  canRecordExpenseState, canRequestAiAssessment, canReviewExpense, canReviewProject, canStartProject, canSubmitProject,
  canUploadReceipt, canViewProject, type Actor } from './rules.ts'

export type ProjectDetailContext = 'project' | 'admin'
export type ProjectDetailPermissions = {
  view: { privateDossier: boolean; assessment: boolean; payout: boolean; moderation: boolean }
  tabs: { needs: boolean; updates: boolean; contributions: boolean; ledger: boolean; history: boolean }
  actions: {
    editDraft: boolean; deleteDraft: boolean; submit: boolean
    review: boolean; requestAi: boolean; start: boolean; complete: boolean; cancel: boolean
    postUpdate: boolean; contribute: boolean; recordOwnContribution: boolean
    recordExpense: boolean; uploadReceipt: boolean; reviewExpenses: boolean
  }
}

export function projectRefFromDetail(data: ProjectDetailData): Pick<ProjectRow, 'status' | 'coordinatorId' | 'treasurerId' | 'payout' | 'hiddenAt'> {
  return { status: data.status, coordinatorId: data.coordinator.id, treasurerId: data.treasurer?.id ?? null,
    payout: data.payout, hiddenAt: data.moderation?.hiddenAt ?? null }
}

/** Quyền mở form theo trạng thái hiện tại, không thay validation của request ghi. */
export function buildProjectPermissions(data: ProjectDetailData, viewer: Actor | null, context: ProjectDetailContext = 'project'): ProjectDetailPermissions {
  const ref = projectRefFromDetail(data)
  const readable = canViewProject(ref, viewer) && (context !== 'admin' || viewer?.role === 'admin')
  const isOwner = viewer?.id === data.coordinator.id
  const privateDossier = readable && (isOwner || viewer?.role === 'admin' || (viewer?.role === 'verifier' && data.status === 'pending_verification' && !ref.hiddenAt))
  const payout = readable && (isOwner || viewer?.role === 'verifier' || (context === 'admin' && viewer?.role === 'admin'))
  const hasMoney = data.needs.some((need) => need.kind === 'money')
  const hasVnd = data.needs.some((need) => need.kind === 'money' && need.unit === 'VND' && !need.moneyUnitReviewRequired)
  const pendingExpenses = data.expenses.filter((expense) => expense.status === 'pending').length
  const hasPublicLifecycle = readable && PUBLIC_PROJECT_STATUSES.includes(data.status)
  const actor = readable ? viewer : null
  return {
    view: { privateDossier, assessment: privateDossier, payout, moderation: readable && (isOwner || viewer?.role === 'admin') && !!ref.hiddenAt },
    tabs: { needs: readable, updates: hasPublicLifecycle, contributions: hasPublicLifecycle, ledger: hasPublicLifecycle && hasMoney, history: readable },
    actions: {
      editDraft: !!actor && canEditProject(ref, actor).ok, deleteDraft: !!actor && canDeleteProject(ref, actor).ok,
      submit: !!actor && canSubmitProject(ref, actor).ok, review: !!actor && canReviewProject(ref, actor, { decision: 'approve' }).ok,
      requestAi: !!actor && canRequestAiAssessment(ref, actor).ok, start: !!actor && canStartProject(ref, actor).ok,
      complete: !!actor && canCompleteProjectState(ref, actor, data.contributions,
        pendingExpenses, data.pendingMoneyContributionCount).ok,
      cancel: !!actor && canCancelProjectState(ref, actor).ok, postUpdate: !!actor && canPostUpdateState(ref, actor).ok,
      recordOwnContribution: !!actor && data.needs.some((need) => canRecordOwnContribution(ref, need, 1, actor).ok),
      contribute: !!actor && data.needs.some((need) => need.kind !== 'money' && canCommit(ref, need, 1, actor).ok),
      recordExpense: !!actor && hasVnd && pendingExpenses === 0 && canRecordExpenseState(ref, actor).ok,
      uploadReceipt: !!actor && hasVnd && canUploadReceipt(ref, actor).ok,
      reviewExpenses: !!actor && data.expenses.some((expense) => canReviewExpense(ref, actor, { status: expense.status, recordedBy: expense.recordedBy.id }, { decision: 'approve' }).ok),
    },
  }
}
