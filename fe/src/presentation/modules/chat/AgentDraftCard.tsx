'use client'

import { useEffect, useRef, useState } from 'react'
import type { AgentActionDraft, AgentActionReceipt, AgentDraftUpdate } from '@gomnang/domain/agent.ts'
import { confirmAgentDraft, updateAgentDraft } from '@/libs/api/chat.ts'
import { toApiError } from '@/libs/api/errors.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Input } from '@/presentation/components/ui/input.tsx'
import { Textarea } from '@/presentation/components/ui/textarea.tsx'

const isUncertain = (code: string) => ['NETWORK_ERROR', 'TIMEOUT', 'INVALID_RESPONSE'].includes(code)
const isTerminalDraftError = (code: string) => ['AGENT_DRAFT_EXPIRED', 'AGENT_DRAFT_CANCELLED', 'AGENT_DRAFT_NOT_FOUND'].includes(code)

export function agentDraftTitle(draft: AgentActionDraft) {
  return draft.type === 'create_contribution' ? `Góp ${draft.target.needLabel} cho ${draft.target.projectName}`
    : draft.type === 'report_handover' ? `Bàn giao ${draft.target.quantity} ${draft.target.unit} · ${draft.target.label}`
      : `${draft.input.decision === 'approve' ? 'Duyệt' : 'Trả hồ sơ'} · ${draft.target.projectName}`
}

export function AgentDraftCard({ draft, onChange, onConfirmed, onUncertain, onEditByChat, editingByChat, onStale, disabled }: {
  draft: AgentActionDraft
  onChange: (draft: AgentActionDraft | null) => void
  onConfirmed: (receipt: AgentActionReceipt) => void
  onUncertain: (value: boolean) => void
  onEditByChat?: (draft: AgentActionDraft) => void
  editingByChat?: boolean
  onStale?: () => void
  disabled?: boolean
}) {
  const initial = draft.type === 'create_contribution' ? String(draft.input.quantity)
    : draft.type === 'report_handover' ? draft.input.note ?? '' : draft.input.reason ?? ''
  const [value, setValue] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [error, setError] = useState('')
  const [closed, setClosed] = useState(false)
  const running = useRef(false)
  const mounted = useRef(false)
  const preserveInput = useRef(false)
  const seenVersion = useRef(draft.version)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => {
    if (seenVersion.current === draft.version) return
    seenVersion.current = draft.version
    if (preserveInput.current) {
      preserveInput.current = false
      return
    }
    setValue(initial)
    setError('')
    setClosed(false)
  }, [draft.version, initial])
  const quantity = Number(value)
  const valid = draft.type === 'create_contribution'
    ? Number.isInteger(quantity) && quantity > 0 && quantity <= 10_000_000
    : draft.type !== 'review_project' || draft.input.decision !== 'reject' || !!value.trim()
  const changed = value !== initial
  const locked = disabled || busy
  const title = agentDraftTitle(draft)
  const confirmLabel = draft.type === 'create_contribution' ? 'Xác nhận góp'
    : draft.type === 'report_handover' ? 'Đã bàn giao' : draft.input.decision === 'approve' ? 'Xác nhận duyệt' : 'Xác nhận trả hồ sơ'
  const field = draft.type === 'create_contribution' ? `Số lượng (${draft.target.unit})`
    : draft.type === 'report_handover' ? 'Ghi chú bàn giao' : 'Lý do'

  async function act(kind: 'save' | 'cancel' | 'confirm') {
    if (running.current || locked || (uncertain && kind !== 'confirm')) return
    running.current = true
    setBusy(true)
    setError('')
    try {
      if (kind === 'confirm') {
        const receipt = await confirmAgentDraft(draft.id, draft.version)
        if (mounted.current) onConfirmed(receipt)
      } else {
        const body: AgentDraftUpdate = kind === 'cancel' ? { version: draft.version, cancel: true }
          : { version: draft.version, changes: draft.type === 'create_contribution' ? { quantity }
              : draft.type === 'report_handover' ? { note: value } : { reason: value } }
        const next = await updateAgentDraft(draft.id, body)
        if (mounted.current) onChange(next)
      }
    } catch (cause) {
      if (!mounted.current) return
      const error = toApiError(cause)
      if (kind === 'confirm') {
        const unknown = isUncertain(error.code) || error.status >= 500
        setUncertain(unknown)
        onUncertain(unknown)
      }
      if (error.code === 'AGENT_DRAFT_VERSION_CHANGED') {
        preserveInput.current = true
        onStale?.()
      } else if (isTerminalDraftError(error.code)) {
        setClosed(true)
        onStale?.()
      }
      setError(error.message)
    } finally {
      running.current = false
      if (mounted.current) setBusy(false)
    }
  }

  return <section aria-label="Bản nháp Agent" className="space-y-2 rounded-xl border p-3 text-sm">
    <p className="font-semibold">{title}</p>
    {draft.type === 'review_project' && <p className="text-xs text-muted-foreground">Lần nộp {draft.target.expectedSubmissionNo ?? 'hồ sơ cũ'}</p>}
    <label className="block space-y-1">
      <span>{field}</span>
      {draft.type === 'create_contribution'
        ? <Input type="number" min={1} max={10_000_000} step={1} value={value} onChange={event => setValue(event.target.value)} disabled={locked || uncertain} />
        : <Textarea value={value} onChange={event => setValue(event.target.value)} maxLength={draft.type === 'report_handover' ? 500 : 1000} disabled={locked || uncertain} />}
    </label>
    {error && <p className="text-destructive" role="alert">{error}</p>}
    <div className="flex flex-wrap gap-2">
      {closed ? <Button type="button" size="sm" variant="outline" onClick={() => onChange(null)}>Bỏ thẻ</Button> : <>
        {changed && <Button type="button" size="sm" variant="outline" disabled={locked || !valid || uncertain} onClick={() => void act('save')}>Lưu chỉnh sửa</Button>}
        <Button type="button" size="sm" disabled={locked || !valid || changed} onClick={() => void act('confirm')}>{uncertain ? 'Kiểm tra lại kết quả' : confirmLabel}</Button>
        {onEditByChat && <Button type="button" size="sm" variant="outline" disabled={locked || uncertain} onClick={() => onEditByChat(draft)}>{editingByChat ? 'Đang sửa bằng chat' : 'Sửa bằng chat'}</Button>}
        <Button type="button" size="sm" variant="ghost" disabled={locked || uncertain} onClick={() => void act('cancel')}>Hủy nháp</Button>
      </>}
    </div>
  </section>
}
