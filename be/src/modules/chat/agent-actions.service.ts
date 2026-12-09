import { draftEvent, linkRequestToInteraction, openDraftInteraction } from './agent-interactions.repository.ts'
import { randomUUID } from 'node:crypto'
import type { AgentActionDraft, AgentActionReceipt, AgentChatRequest, AgentDraftUpdate } from '@gomnang/domain/agent.ts'
import { canCommit, canTransitionContribution, canViewProject, validateReviewReason } from '@gomnang/domain/rules.ts'
import type { UserRow } from '@gomnang/domain/types.ts'
import type { Db, Tx } from '../../infrastructure/database/client.ts'
import { HttpError, ensure } from '../../common/errors/http-error.ts'
import type { ContributionsDeps } from '../contributions/contributions.types.ts'
import { commitContributionInTransaction, transitionContributionInTransaction } from '../contributions/contributions.service.ts'
import { agentActionDraft, agentActionReceipt } from './agent.schema.ts'
import { agentTargetUnavailable, type AgentToolHandlers } from './chat.tools.ts'
import * as draftRepository from './agent-actions.repository.ts'

const DRAFT_TTL = 15 * 60_000
const RECEIPT_TTL = 24 * 60 * 60_000
const CONTRIBUTION_KINDS = ['goods', 'labor'] as const
export type AgentActionDeps = Pick<ContributionsDeps, 'db' | 'projects' | 'contributions' | 'audit' | 'events'> & {
  now?: () => Date
  review?: (tx: Tx, id: string, input: { decision: 'approve' | 'reject'; reason?: string; expectedSubmissionNo: number | null }, actor: UserRow) => Promise<'published' | 'draft'>
}
const missing = () => new HttpError(404, 'AGENT_DRAFT_NOT_FOUND', 'Không tìm thấy bản nháp.')
const expired = () => new HttpError(409, 'AGENT_DRAFT_EXPIRED', 'Bản nháp đã hết hạn. Bạn có thể chuẩn bị lại.')
export const targetConflict = () => new HttpError(409, 'AGENT_TARGET_CONFLICT', 'Bạn muốn xử lý mục đang mở hay mục bạn vừa nhắc tới?')
const now = (deps: Pick<AgentActionDeps, 'now'>) => deps.now?.() ?? new Date()
export const editsDraft = (message: string) => /^(?:(?:hãy|tôi muốn) +)?(?:sửa|đổi|chỉnh|cập nhật)\s/iu.test(message.normalize('NFC').trim())

async function ownDraft(tx: Tx, id: string, version: number, actor: UserRow) {
  const row = await draftRepository.lockDraft(tx, id, actor.id)
  if (!row) throw missing()
  if (actor.role !== (row.type === 'review_project' ? 'verifier' : 'user'))
    throw new HttpError(403, 'AGENT_ACTION_FORBIDDEN', 'Tài khoản hiện tại không có quyền thực hiện thao tác này.')
  if (row.version !== version)
    throw new HttpError(409, 'AGENT_DRAFT_VERSION_CHANGED', 'Bản nháp đã thay đổi. Hãy xem lại trước khi gửi.')
  return row
}

function pendingDraft(row: draftRepository.DraftRow, time: Date) {
  if (row.status === 'cancelled') throw new HttpError(409, 'AGENT_DRAFT_CANCELLED', 'Bản nháp đã hủy.')
  if (row.status !== 'pending' || row.expiresAt <= time || !row.payload) throw expired()
  return agentActionDraft.parse(row.payload)
}

function editedDraft(draft: AgentActionDraft, changes: Extract<AgentDraftUpdate, { changes: unknown }>['changes']) {
  const version = draft.version + 1
  if (draft.type === 'create_contribution' && 'quantity' in changes)
    return agentActionDraft.parse({ ...draft, version, input: { quantity: changes.quantity } })
  if (draft.type === 'report_handover' && 'note' in changes)
    return agentActionDraft.parse({ ...draft, version, input: { note: changes.note.trim() || undefined } })
  if (draft.type === 'review_project' && 'reason' in changes) {
    const input = { ...draft.input, reason: changes.reason.trim() || undefined }
    ensure(validateReviewReason(input))
    return agentActionDraft.parse({ ...draft, version, input })
  }
  throw new HttpError(400, 'BAD_REQUEST', 'Trường chỉnh sửa không phù hợp với bản nháp.')
}

export async function changeDraft(deps: Pick<AgentActionDeps, 'db' | 'now'>, id: string, update: AgentDraftUpdate, actor: UserRow) {
  return deps.db.transaction(async tx => {
    const row = await ownDraft(tx, id, update.version, actor)
    const draft = pendingDraft(row, now(deps))
    if ('cancel' in update) {
      await draftRepository.cancelDraft(tx, id)
      await draftEvent(tx, row.interactionId, id, row.version, 'cancel', now(deps), 'Đã hủy bản nháp.')
      return null
    }
    const changed = editedDraft(draft, update.changes)
    await draftRepository.updateDraft(tx, id, changed)
    await draftEvent(tx, row.interactionId, id, changed.version, 'edit', now(deps), 'Đã cập nhật bản nháp.')
    return changed
  })
}

export async function readSelectedDraft(deps: Pick<AgentActionDeps, 'db' | 'now'>, id: string, version: number, actor: UserRow) {
  return deps.db.transaction(async tx => pendingDraft(await ownDraft(tx, id, version, actor), now(deps)))
}

export async function confirmDraft(deps: AgentActionDeps, id: string, version: number, actor: UserRow): Promise<AgentActionReceipt> {
  const saved = await deps.db.transaction(async tx => {
    const row = await ownDraft(tx, id, version, actor)
    const time = now(deps)
    if (row.status === 'confirmed') {
      if (!row.receipt || !row.confirmedAt || time.getTime() - row.confirmedAt.getTime() >= RECEIPT_TTL) throw expired()
      return { receipt: agentActionReceipt.parse(row.receipt) }
    }
    const draft = pendingDraft(row, time)
    let publish: string | undefined
    let result: AgentActionReceipt['result']
    if (draft.type === 'create_contribution') {
      const id = await commitContributionInTransaction(deps, tx, draft.target.projectId, {
        needItemId: draft.target.needItemId, quantity: draft.input.quantity,
      }, actor, CONTRIBUTION_KINDS)
      publish = draft.target.projectId
      result = { contributionId: id, status: 'committed' }
    } else if (draft.type === 'report_handover') {
      publish = await transitionContributionInTransaction(deps, tx, draft.target.contributionId,
        { to: 'delivered', note: draft.input.note }, actor, true)
      result = { contributionId: draft.target.contributionId, status: 'delivered' }
    } else {
      if (!deps.review) throw agentTargetUnavailable()
      const status = await deps.review(tx, draft.target.projectId,
        { ...draft.input, expectedSubmissionNo: draft.target.expectedSubmissionNo }, actor)
      result = { projectId: draft.target.projectId, status, accessLost: status === 'draft' }
    }
    const receipt = agentActionReceipt.parse({ draftId: id, version, type: draft.type, confirmedAt: now(deps).toISOString(), result })
    await draftRepository.recordReceipt(tx, id, receipt)
    await draftEvent(tx, row.interactionId, id, version, 'confirm', time, draft.type === 'report_handover' ? 'Đã báo bàn giao. Người điều phối sẽ xác nhận.' : 'Đã ghi nhận cam kết góp.')
    return { receipt, publish }
  })
  if (saved.publish) deps.events?.publish(saved.publish)
  return saved.receipt
}

type DraftData = AgentActionDraft extends infer Draft ? Draft extends AgentActionDraft
  ? Omit<Draft, 'id' | 'version' | 'expiresAt'> : never : never

function sameTarget(previous: AgentActionDraft, next: DraftData) {
  switch (previous.type) {
    case 'create_contribution': return next.type === previous.type && previous.target.needItemId === next.target.needItemId
    case 'report_handover': return next.type === previous.type && previous.target.contributionId === next.target.contributionId
    case 'review_project': return next.type === previous.type && previous.target.projectId === next.target.projectId &&
      previous.target.expectedSubmissionNo === next.target.expectedSubmissionNo && previous.input.decision === next.input.decision
  }
}

export async function storeDraft(
  deps: { db: Db; now?: () => Date }, data: DraftData, input: AgentChatRequest & { runId?: string }, actor: UserRow, signal?: AbortSignal,
) {
  return deps.db.transaction(async tx => {
    const time = now(deps)
    let selected = input.selectedDraft
    if (!selected && editsDraft(input.message)) {
      // User phải chọn rõ nháp bằng nút Sửa bằng chat; backend không tự dò.
      if (actor.role === 'user') throw new HttpError(409, 'AGENT_TARGET_CONFLICT', 'Mở bản nháp cần sửa trong mục Bản nháp chờ xác nhận và bấm Sửa bằng chat.')
      const rows = await draftRepository.activeDrafts(tx, actor.id, data.type, time)
      const matches = rows.filter(row => (!input.interactionId || row.interactionId === input.interactionId) && row.payload && sameTarget(row.payload, data))
      if (matches.length !== 1) {
        throw new HttpError(409, 'AGENT_TARGET_CONFLICT', matches.length
          ? 'Có nhiều bản nháp phù hợp. Bạn muốn chỉnh bản nháp nào?' : 'Chọn bản nháp bạn muốn chỉnh trước.')
      }
      selected = { id: matches[0].id, version: matches[0].version }
    }
    let interactionId = input.interactionId
    if (selected) {
      const { id, version } = selected
      const selectedRow = await ownDraft(tx, id, version, actor)
      if (selectedRow.interactionId && input.interactionId && selectedRow.interactionId !== input.interactionId) throw targetConflict()
      const previous = pendingDraft(selectedRow, time)
      // Lượt sửa nháp của User chưa thuộc việc nào; việc được xác định khi lưu nháp thành công.
      const chatEdit = actor.role === 'user' && !!input.runId && !input.interactionId
      if (sameTarget(previous, data)) {
        const changes = data.type === 'create_contribution' ? { quantity: data.input.quantity }
          : data.type === 'report_handover' ? { note: data.input.note ?? '' } : { reason: data.input.reason ?? '' }
        const updated = editedDraft(previous, changes)
        signal?.throwIfAborted()
        await draftRepository.updateDraft(tx, id, updated)
        if (chatEdit && selectedRow.interactionId) {
          await linkRequestToInteraction(tx, input.runId!, selectedRow.interactionId)
          await draftEvent(tx, selectedRow.interactionId, id, updated.version, 'edit', time, 'Đã cập nhật bản nháp.')
        }
        signal?.throwIfAborted()
        return updated
      }
      signal?.throwIfAborted()
      // Đổi đối tượng: User giữ nháp cũ và tạo nháp mới với việc riêng. Verifier giữ quy tắc thay thế hiện hành.
      if (actor.role !== 'user') await draftRepository.cancelDraft(tx, id)
      else if (chatEdit) interactionId = await openDraftInteraction(tx, input.runId!, time)
    }
    const draft = agentActionDraft.parse({ ...data, id: randomUUID(), version: 1, expiresAt: new Date(time.getTime() + DRAFT_TTL).toISOString() })
    signal?.throwIfAborted()
    await draftRepository.insertDraft(tx, actor.id, draft, time, interactionId)
    signal?.throwIfAborted()
    return draft
  })
}

export function createActionTools(deps: AgentActionDeps): AgentToolHandlers {
  return {
    async prepareContribution({ projectId, needItemId, quantity }, input, actor, signal) {
      if (actor?.role !== 'user') throw agentTargetUnavailable()
      if (input.context && (input.context.kind !== 'project' || input.context.projectId !== projectId)) throw targetConflict()
      const project = await deps.projects.findProject(deps.db, projectId)
      if (!project || project.hiddenAt || !canViewProject(project, actor)) throw agentTargetUnavailable()
      const detail = await deps.projects.loadVisibleDetail(deps.db, projectId, actor)
      const need = detail?.needs.find(item => item.id === needItemId)
      if (!need || (need.kind !== 'goods' && need.kind !== 'labor')) throw agentTargetUnavailable()
      ensure(canCommit(project, need, quantity, actor))
      const draft = await storeDraft(deps, {
        type: 'create_contribution',
        target: { projectId, projectName: project.name, needItemId, needLabel: need.label, unit: need.unit, needKind: need.kind },
        input: { quantity },
      }, input, actor, signal)
      return { data: { type: draft.type }, draft }
    },
    async prepareHandover({ contributionId, note }, input, actor, signal) {
      if (actor?.role !== 'user') throw agentTargetUnavailable()
      const context = input.context
      if (context?.kind === 'verification' || (context?.kind === 'handover' && context.contributionId !== contributionId)) throw targetConflict()
      const row = await deps.contributions.findContribution(deps.db, contributionId)
      if (!row || row.contributorId !== actor.id) throw agentTargetUnavailable()
      if (context?.kind === 'project' && context.projectId !== row.projectId) throw targetConflict()
      const project = await deps.projects.findProject(deps.db, row.projectId)
      const need = await deps.contributions.findNeed(deps.db, row.needItemId)
      if (!project || !need || project.hiddenAt || !canViewProject(project, actor)) throw agentTargetUnavailable()
      ensure(canTransitionContribution(row, 'delivered', project, need.kind, actor))
      const draft = await storeDraft(deps, {
        type: 'report_handover',
        target: { projectId: row.projectId, contributionId, label: need.label, quantity: row.quantity, unit: need.unit },
        input: { note: note?.trim() || undefined },
      }, input, actor, signal)
      return { data: { type: draft.type }, draft }
    },
  }
}
