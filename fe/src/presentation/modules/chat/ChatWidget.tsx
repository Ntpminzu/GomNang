'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { getAgentHistory, getPendingDrafts, askAgent, askChat, getAgentModel, getChatModel } from '../../../libs/api/chat.ts'
import { usePathname } from 'next/navigation'
import type {
  AgentActiveClarification, AgentProjectChoice, HistoryEvent, AgentActionDraft, AgentChatRequest, AgentChatResult, AgentContext, AgentManualTarget,
} from '@gomnang/domain/agent.ts'
import type { ChatModelInfo } from '@gomnang/domain/types.ts'
import { buildChatHistory, type ChatUiTurn } from '../../../libs/chat-history.ts'
import { toApiError, type ApiError } from '../../../libs/api/errors.ts'
import { isMockMode } from '../../../libs/config/env.ts'
import { ChevronDown, ChevronRight, MessageCircle, Send, X } from 'lucide-react'
import { Button } from '../../components/ui/button.tsx'
import { Textarea } from '../../components/ui/textarea.tsx'
import { cn } from '../../../libs/utils/cn.ts'
import { useSession } from '../../providers/SessionProvider.tsx'
import { AgentDraftCard, agentDraftTitle } from './AgentDraftCard.tsx'
import { AGENT_OPEN, notifyAgentConfirmed, type AgentOpenDetail } from './agent-context.ts'

const SESSION_PREFIX = 'gomnang:agent:conversation:'
const UUID_PATTERN = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i
const DRAFT_CONFLICT_CODES = ['AGENT_DRAFT_VERSION_CHANGED', 'AGENT_DRAFT_EXPIRED', 'AGENT_DRAFT_CANCELLED', 'AGENT_DRAFT_NOT_FOUND']
const UNCERTAIN_SEND_CODES = ['NETWORK_ERROR', 'TIMEOUT', 'INVALID_RESPONSE', 'AGENT_MESSAGE_PENDING']
let bootSanitized = false
let activeOwnerId: string | undefined

function sanitizeSessionOnBoot() {
  if (bootSanitized || typeof window === 'undefined') return
  bootSanitized = true
  try {
    const entry = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined
    if (entry?.type !== 'reload') {
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith(SESSION_PREFIX)) sessionStorage.removeItem(key)
      }
    }
  } catch { /* ignore storage errors */ }
}

function readStoredConversation(userId?: string): string | undefined {
  if (!userId || typeof window === 'undefined') return undefined
  sanitizeSessionOnBoot()
  try {
    if (activeOwnerId && activeOwnerId !== userId) sessionStorage.removeItem(SESSION_PREFIX + activeOwnerId)
    activeOwnerId = userId
    const saved = sessionStorage.getItem(SESSION_PREFIX + userId)
    return saved && UUID_PATTERN.test(saved) ? saved : undefined
  } catch {
    return undefined
  }
}

function writeStoredConversation(userId: string | undefined, id: string | undefined) {
  if (!userId || typeof window === 'undefined') return
  try {
    if (id) sessionStorage.setItem(SESSION_PREFIX + userId, id)
    else sessionStorage.removeItem(SESSION_PREFIX + userId)
  } catch { /* ignore storage errors */ }
}

function manualPath(target: AgentManualTarget) {
  switch (target.kind) {
    case 'project': return `/projects/${target.projectId}`
    case 'dashboard': return '/me'
    case 'verification_queue': return '/verify'
    default: return '/'
  }
}

function scheduleAt(deadline: number, callback: () => void) {
  let timer: ReturnType<typeof setTimeout>
  function schedule() {
    timer = setTimeout(() => {
      if (Date.now() < deadline) schedule()
      else callback()
    }, Math.min(2_147_483_647, Math.max(1, deadline - Date.now())))
  }
  schedule()
  return () => clearTimeout(timer)
}

export function ChatWidget({ contextualOnly = false }: { contextualOnly?: boolean }) {
  const { user } = useSession()
  const isUser = user?.role === 'user'
  const pathname = usePathname()
  const [agentMode, setAgentMode] = useState(false)
  const [lastResult, setLastResult] = useState<AgentChatResult | null>(null)
  const [chosenContext, setChosenContext] = useState<AgentContext>()
  const [conversationId, setConversationId] = useState<string | undefined>(() => isUser ? readStoredConversation(user?.id) : undefined)
  const [conversationExpiresAt, setConversationExpiresAt] = useState<string>()
  const [sessionExpired, setSessionExpired] = useState(false)
  const [activeClarification, setActiveClarification] = useState<AgentActiveClarification | null>(null)
  const [pendingDrafts, setPendingDrafts] = useState<AgentActionDraft[]>([])
  const [draftsOpen, setDraftsOpen] = useState(false)
  const [viewedDraftId, setViewedDraftId] = useState<string | null>(null)
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null)
  const [localDraft, setLocalDraft] = useState<AgentActionDraft | null>(null)
  const [confirmUncertain, setConfirmUncertain] = useState(false)
  const [draftCheckNotice, setDraftCheckNotice] = useState(false)
  const acknowledged = useRef(new Set<string>())
  const [archive, setArchive] = useState<HistoryEvent[]>([])
  const [older, setOlder] = useState<string | null>(null)
  const [archiveError, setArchiveError] = useState('')
  const [draftsError, setDraftsError] = useState('')
  const [revision, refresh] = useState(0)
  const historyAbort = useRef<AbortController | null>(null)
  const draftsAbort = useRef<AbortController | null>(null)
  const loadingOlder = useRef(false)
  const retryKey = useRef<{ signature: string; request: AgentChatRequest } | undefined>(undefined)
  const pending = useRef<AbortController | null>(null)
  const previousUser = useRef<string | undefined>(user?.id)
  const screenProject = pathname?.match(/^\/projects\/([\da-f-]{36})$/i)?.[1]
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [messages, setMessages] = useState<ChatUiTurn[]>([])
  const [model, setModel] = useState<ChatModelInfo | null>(null)
  const [modelError, setModelError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const contextTrigger = useRef<HTMLElement | null>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const formRef = useRef<HTMLFormElement>(null)

  const personal = open && isUser && !isMockMode
  const editingDraft = isUser && editingDraftId
    ? pendingDrafts.find(item => item.id === editingDraftId) ?? null
    : null
  const activeCard = isUser
    ? pendingDrafts.find(item => item.id === viewedDraftId) ?? null
    : localDraft
  const sendUncertain = isUser && !!retryKey.current

  function dropConversation() {
    if (isUser) writeStoredConversation(user?.id, undefined)
    retryKey.current = undefined
    setConversationExpiresAt(undefined)
    setSessionExpired(true)
    setConversationId(undefined)
    setActiveClarification(null)
    setChosenContext(undefined)
  }

  function upsertPendingDraft(next: AgentActionDraft) {
    draftsAbort.current?.abort()
    setPendingDrafts(current => {
      const exists = current.some(item => item.id === next.id)
      return exists ? current.map(item => item.id === next.id ? next : item) : [next, ...current]
    })
  }

  function removePendingDraft(id: string) {
    draftsAbort.current?.abort()
    setPendingDrafts(current => current.filter(item => item.id !== id))
    setEditingDraftId(current => current === id ? null : current)
    setViewedDraftId(current => current === id ? null : current)
    setLocalDraft(current => current?.id === id ? null : current)
  }

  useEffect(() => {
    if (!isUser && activeOwnerId) {
      writeStoredConversation(activeOwnerId, undefined)
      activeOwnerId = undefined
    }
  }, [isUser])

  useEffect(() => {
    if (!personal) return
    const controller = new AbortController()
    historyAbort.current = controller
    getAgentHistory({ conversationId }, controller.signal).then(page => {
      if (controller.signal.aborted) return
      for (const item of page.items) acknowledged.current.add(item.id)
      setArchive(page.items)
      setOlder(page.nextCursor)
      setActiveClarification(conversationId ? (page.activeClarification ?? null) : null)
      setConversationExpiresAt(conversationId ? page.conversationExpiresAt : undefined)
      setArchiveError('')
      if (!loadingOlder.current) requestAnimationFrame(() => endRef.current?.scrollIntoView({ block: 'end' }))
    }).catch(reason => {
      if (controller.signal.aborted) return
      const failure = toApiError(reason)
      if (failure.code === 'AGENT_CONVERSATION_NOT_FOUND' && conversationId) {
        dropConversation()
        return
      }
      if (conversationId) setActiveClarification(null)
      setArchiveError(failure.message)
    })
    return () => controller.abort()
  }, [personal, user?.id, conversationId, revision])

  useEffect(() => {
    if (!personal) return
    const controller = new AbortController()
    draftsAbort.current = controller
    getPendingDrafts(controller.signal).then(drafts => {
      if (controller.signal.aborted) return
      const ids = new Set(drafts.map(item => item.id))
      setPendingDrafts(drafts)
      setViewedDraftId(current => current && ids.has(current) ? current : null)
      setEditingDraftId(current => current && ids.has(current) ? current : null)
      setDraftsError('')
    }).catch(reason => {
      if (!controller.signal.aborted) setDraftsError(toApiError(reason).message)
    })
    return () => controller.abort()
  }, [personal, user?.id, revision])

  useEffect(() => {
    if (isUser && confirmUncertain && !activeCard) {
      setConfirmUncertain(false)
      setDraftCheckNotice(true)
    }
  }, [isUser, confirmUncertain, activeCard])

  useEffect(() => {
    if (!personal || !archive.length) return
    const expiries = archive.flatMap(item => item.expiresAt ? [Date.parse(item.expiresAt)] : []).filter(Number.isFinite)
    if (!expiries.length) return
    return scheduleAt(Math.min(...expiries), () => {
      setArchive(items => items.filter(item => !item.expiresAt || Date.parse(item.expiresAt) > Date.now()))
    })
  }, [personal, archive])

  useEffect(() => {
    const expiry = conversationExpiresAt ? Date.parse(conversationExpiresAt) : NaN
    if (!personal || !conversationId || !Number.isFinite(expiry)) return
    const recheckAt = expiry > Date.now() ? expiry : Date.now() + 5000
    return scheduleAt(recheckAt, () => {
      setActiveClarification(null)
      refresh(value => value + 1)
    })
  }, [personal, conversationId, conversationExpiresAt, revision])

  useEffect(() => {
    if (!personal || !pendingDrafts.length) return
    const expiries = pendingDrafts.map(item => Date.parse(item.expiresAt)).filter(Number.isFinite)
    if (!expiries.length) return
    const timer = setTimeout(() => refresh(value => value + 1), Math.min(2_147_483_647, Math.max(1, Math.min(...expiries) - Date.now() + 50)))
    return () => clearTimeout(timer)
  }, [personal, pendingDrafts])

  async function loadOlder() {
    const controller = historyAbort.current, box = endRef.current?.parentElement
    if (!older || !controller || controller.signal.aborted || loadingOlder.current || !box) return
    loadingOlder.current = true
    try {
      const page = await getAgentHistory({ before: older }, controller.signal)
      if (controller.signal.aborted) return
      const height = box.scrollHeight
      setArchive(previous => [...page.items, ...previous]); setOlder(page.nextCursor)
      requestAnimationFrame(() => { box.scrollTop += box.scrollHeight - height })
    } catch (reason) { if (!controller.signal.aborted) setArchiveError(toApiError(reason).message) }
    finally { loadingOlder.current = false }
  }

  useEffect(() => { if (open) inputRef.current?.focus() }, [open])
  useEffect(() => { if (open) endRef.current?.scrollIntoView({ block: 'end' }) }, [messages, busy, open])
  useEffect(() => {
    const switched = previousUser.current !== user?.id
    if (switched && previousUser.current) writeStoredConversation(previousUser.current, undefined)
    previousUser.current = user?.id
    pending.current?.abort()
    pending.current = null
    acknowledged.current.clear()
    setArchive([]); setPendingDrafts([]); setDraftsOpen(false); setOlder(null); setArchiveError('')
    retryKey.current = undefined
    setConversationExpiresAt(undefined)
    setSessionExpired(false)
    setDraftCheckNotice(false)
    setDraftsError('')
    setMessages([])
    setDraft('')
    setBusy(false)
    setError(null)
    setLastResult(null)
    setChosenContext(undefined)
    setActiveClarification(null)
    setConversationId(user?.role === 'user' ? readStoredConversation(user.id) : undefined)
    setViewedDraftId(null)
    setEditingDraftId(null)
    setLocalDraft(null)
    setConfirmUncertain(false)
    return () => { pending.current?.abort() }
  }, [user?.id])

  useEffect(() => {
    function openFromScreen(event: Event) {
      if (pending.current || retryKey.current) return
      const { context, message } = (event as CustomEvent<AgentOpenDetail>).detail
      if (document.activeElement instanceof HTMLElement) contextTrigger.current = document.activeElement
      setEditingDraftId(null); setViewedDraftId(null); setLocalDraft(null)
      setChosenContext(context)
      setDraft(message)
      setOpen(true)
      setError(null)
    }
    window.addEventListener(AGENT_OPEN, openFromScreen)
    return () => window.removeEventListener(AGENT_OPEN, openFromScreen)
  }, [])

  useEffect(() => {
    setChosenContext(undefined)
  }, [pathname])
  useEffect(() => {
    if (!open || isMockMode) return
    let active = true
    const request = new AbortController()
    getAgentModel(request.signal)
      .then(async (agent) => {
        if (!active) return
        const info = agent ?? (await getChatModel())
        if (active) {
          setModel(info)
          setAgentMode(!!agent)
          setModelError(null)
        }
      })
      .catch((err) => {
        if (active) setModelError(toApiError(err).message)
      })
    return () => {
      active = false
      request.abort()
    }
  }, [open])

  const canChat = model?.available

  async function sendMessage(
    message: string,
    context?: AgentContext,
    projectChoice?: AgentProjectChoice,
    retry?: AgentChatRequest
  ) {
    if (
      !message.trim() ||
      pending.current ||
      isMockMode ||
      !canChat ||
      confirmUncertain
    )
      return
    if (projectChoice && !conversationId) return
    if (
      sendUncertain &&
      !retry &&
      (!projectChoice || activeClarification?.requestId !== projectChoice.requestId)
    )
      return
    const controller = new AbortController()
    pending.current = controller
    const history = buildChatHistory(messages)
    const previousTyped = draft
    const selectedDraft = retry
      ? retry.selectedDraft
      : !projectChoice
        ? isUser
          ? editingDraft
            ? { id: editingDraft.id, version: editingDraft.version }
            : undefined
          : localDraft
            ? { id: localDraft.id, version: localDraft.version }
            : undefined
        : undefined
    const ordinaryUserTurn = agentMode && isUser && !selectedDraft
    if (ordinaryUserTurn) {
      historyAbort.current?.abort()
      setActiveClarification(null)
    }
    if (!projectChoice) setDraft('')
    setError(null)
    setMessages((current) => [...current, { role: 'user', content: message }])
    setBusy(true)
    try {
      if (agentMode) {
        const effectiveContext = retry
          ? retry.context
          : projectChoice || (isUser && selectedDraft)
            ? undefined
            : (context ??
              chosenContext ??
              (screenProject && isUser
                ? { kind: 'project', projectId: screenProject }
                : undefined))
        const signature = JSON.stringify([
          message.trim(),
          conversationId ?? null,
          selectedDraft ?? null,
          projectChoice ?? null,
          effectiveContext ?? null,
        ])
        const saved =
          retryKey.current?.signature === signature
            ? retryKey.current.request
            : undefined
        const request: AgentChatRequest = retry ??
          saved ?? {
            message,
            history: isUser ? [] : history,
            context: effectiveContext,
            selectedDraft,
            projectChoice,
            conversationId,
            ...(isUser ? { clientMessageId: crypto.randomUUID() } : {}),
          }
        retryKey.current = { signature, request }
        const answer = await askAgent(request, controller.signal)
        controller.signal.throwIfAborted()
        setConversationId(answer.conversationId)
        setSessionExpired(false)
        if (isUser) writeStoredConversation(user?.id, answer.conversationId)
        retryKey.current = undefined
        setLastResult(answer)
        if (projectChoice) {
          setChosenContext((previous) =>
            previous &&
            (previous.kind !== 'project' ||
              previous.projectId !== projectChoice.projectId)
              ? { kind: 'project', projectId: projectChoice.projectId }
              : screenProject && screenProject !== projectChoice.projectId
                ? { kind: 'project', projectId: projectChoice.projectId }
                : previous
          )
        } else {
          setChosenContext((previous) =>
            previous?.kind === 'verification' && previous.decision
              ? {
                  kind: 'verification',
                  projectId: previous.projectId,
                  expectedSubmissionNo: previous.expectedSubmissionNo,
                }
              : previous
          )
        }
        if (ordinaryUserTurn) {
          historyAbort.current?.abort()
          setActiveClarification(
            answer.kind === 'clarification' && answer.choices?.length
              ? { requestId: answer.runId, choices: answer.choices }
              : null
          )
        }
        if (answer.kind === 'action_draft') {
          if (isUser) {
            upsertPendingDraft(answer.draft)
            setViewedDraftId(answer.draft.id)
            if (selectedDraft) setEditingDraftId(null)
          }
          if (!isUser) setLocalDraft(answer.draft)
        } else if (ordinaryUserTurn) {
          setViewedDraftId(null)
        } else if (!isUser) {
          setLocalDraft(null)
        }
        setMessages((current) => [
          ...current.slice(0, -1),
          { role: 'user', content: message, eventId: answer.runId + ':0' },
          {
            eventId: answer.runId + ':1',
            role: 'assistant',
            content: answer.message,
            sources: answer.sources,
            status:
              answer.kind === 'refused' || answer.kind === 'clarification'
                ? answer.kind
                : 'answered',
            reasonCode: 'reasonCode' in answer ? answer.reasonCode : undefined,
          },
        ])
        if (personal) refresh((n) => n + 1)
      } else {
        const answer = await askChat(message, history, controller.signal)
        controller.signal.throwIfAborted()
        setMessages((current) => [
          ...current,
          {
            role: 'assistant',
            content: answer.reply,
            modelName: answer.generatedByModel ? model?.name : undefined,
            sources: answer.sources,
            status: answer.status,
            reasonCode: answer.reasonCode,
          },
        ])
      }
    } catch (err) {
      if (pending.current !== controller) return
      setMessages((current) => current.slice(0, -1))
      setDraft(projectChoice ? previousTyped : message)
      if (ordinaryUserTurn) {
        historyAbort.current?.abort()
        setActiveClarification(null)
        refresh((n) => n + 1)
      }
      if (controller.signal.aborted) retryKey.current = undefined
      if (!controller.signal.aborted) {
        const failure = toApiError(err)
        if (failure.code === 'AGENT_CONVERSATION_NOT_FOUND') {
          dropConversation()
          setMessages([])
        }
        if (!UNCERTAIN_SEND_CODES.includes(failure.code))
          retryKey.current = undefined
        if (failure.code === 'AGENT_INTERACTION_CHANGED') {
          setActiveClarification(null)
          if (!ordinaryUserTurn) refresh((n) => n + 1)
        }
        if (DRAFT_CONFLICT_CODES.includes(failure.code)) refresh((n) => n + 1)
        setError(failure)
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null
        setBusy(false)
      }
    }
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void sendMessage(draft)
  }

  const projectChoices = isUser
    ? (!busy && !editingDraft && conversationId && activeClarification?.choices.length ? activeClarification : null)
    : (lastResult?.kind === 'clarification' && lastResult.choices?.length ? { requestId: lastResult.runId, choices: lastResult.choices } : null)

  if (contextualOnly && !open) return null

  return <div className="fixed right-4 bottom-4 z-50 flex flex-col items-end gap-3">
    {open && <section className="flex max-h-[min(640px,calc(100dvh-6rem))] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border bg-card shadow-xl" id="chat-panel" aria-label="Trợ lý GOM NẮNG">
      <div className="flex items-center justify-between gap-2 border-b bg-primary px-4 py-3 text-primary-foreground">
        <div><strong className="block text-sm">Trợ lý GOM NẮNG</strong><small className="text-xs opacity-85">{contextualOnly ? 'Hỗ trợ xác minh hồ sơ' : 'Hỗ trợ thông tin dự án'}</small></div>
        <Button type="button" variant="ghost" size="icon" className="text-primary-foreground hover:bg-white/15 hover:text-primary-foreground" onClick={() => { setOpen(false); (contextualOnly ? contextTrigger.current : toggleRef.current)?.focus() }} aria-label="Đóng trợ lý"><X /></Button>
      </div>
      {(isUser || user?.role === 'verifier') && !isMockMode &&
        <p className="border-b px-4 py-2 text-xs text-muted-foreground">Nội dung được lưu 90 ngày từ tin cuối của mỗi phiên. Admin có thể mở nội dung để kiểm tra chất lượng.</p>}
      {personal && pendingDrafts.length > 0 && <div className="border-b px-4 py-2 text-xs">
        <button type="button" className="flex w-full items-center justify-between font-medium" aria-expanded={draftsOpen} onClick={() => setDraftsOpen(value => !value)}>
          <span>Bản nháp chờ xác nhận ({pendingDrafts.length})</span>
          {draftsOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        </button>
        {draftsOpen && <ul className="mt-2 space-y-1.5" aria-label="Danh sách bản nháp chờ xác nhận">
          {pendingDrafts.map(item => {
            const viewing = viewedDraftId === item.id
            return <li key={item.id} className="flex items-center justify-between gap-2 rounded-lg border bg-muted/40 px-2.5 py-1.5">
              <span className="truncate">{agentDraftTitle(item)}</span>
              <Button type="button" size="sm" variant={viewing ? 'secondary' : 'outline'} disabled={busy || confirmUncertain} onClick={() => {
                setViewedDraftId(viewing ? null : item.id)
                setDraftCheckNotice(false)
              }}>{viewing ? 'Đang mở' : 'Mở nháp'}</Button>
            </li>
          })}
        </ul>}
      </div>}
      <div onScroll={event => { if (personal && event.currentTarget.scrollTop === 0) void loadOlder() }} className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite" aria-relevant="additions text">
        {personal && archiveError && <button type="button" onClick={() => refresh(n => n + 1)}>{archiveError} · Tải lại lịch sử</button>}
        {personal && draftsError && <button type="button" onClick={() => refresh(n => n + 1)}>{draftsError} · Tải lại bản nháp</button>}
        {personal && older && <button type="button" onClick={loadOlder}>Xem tin cũ hơn</button>}
        {personal && archive.map(item => <div key={item.id} className={cn('max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap', item.role === 'user' ? 'ml-auto bg-primary text-primary-foreground' : 'bg-muted')}>{item.text}
          {(item.sources ?? messages.find(turn => turn.eventId === item.id)?.sources)?.map(source => <a className="block underline" key={source.id} href={source.url}>{source.citation} {source.title}</a>)}</div>)}
        {messages.length === 0 && !archive.length && <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">{contextualOnly ? 'Bạn có thể nhờ trợ lý rà hồ sơ đang mở hoặc chuẩn bị bản nháp quyết định.' : 'Xin chào! Bạn có thể hỏi cách tạo dự án, đóng góp hoặc tìm dự án công khai.'}</p>}
        {(personal && agentMode ? messages.filter(item => item.eventId ? !acknowledged.current.has(item.eventId) : item.role === 'user' || !archive.some(event => event.kind === 'action' && event.text === item.content)) : messages).map((item, index) => <div key={index} className={cn('max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm', item.role === 'user' ? 'ml-auto bg-primary text-primary-foreground' : 'bg-muted')}>
          <span className="sr-only">{item.role === 'user' ? 'Bạn: ' : 'Trợ lý: '}</span>
          {item.modelName && <span className="mb-1 block text-[11px] text-muted-foreground">{item.modelName}</span>}
          {item.status && item.reasonCode !== 'GREETING' && (item.status !== 'answered' || !!item.sources?.length) && <span className="mb-1 block text-[11px] font-medium text-muted-foreground">{item.status === 'answered' ? 'Trả lời có nguồn' : item.status === 'clarification' ? 'Cần làm rõ' : 'Chưa thể trả lời'}</span>}
          <p className="whitespace-pre-wrap">{item.content}</p>
          {item.sources && item.sources.length > 0 && <div className="mt-2 border-t pt-2 text-xs">
            <strong>Nguồn kiểm tra</strong>
            <ul>{item.sources.map((source) => <li key={source.id}><a className="font-medium text-primary underline-offset-2 hover:underline" href={source.url}>{source.citation} {source.title}</a></li>)}</ul>
          </div>}
        </div>)}
        {projectChoices && <div className="flex flex-wrap gap-2">
          {projectChoices.choices.map(choice => <Button key={choice.id} type="button" variant="outline" size="sm" disabled={busy} onClick={() => {
            if (isUser) {
              void sendMessage(choice.label, undefined, { requestId: projectChoices.requestId, projectId: choice.id })
              return
            }
            const context = { kind: 'project', projectId: choice.id } as const
            setChosenContext(context)
            const question = [...messages].reverse().find(message => message.role === 'user')
            void sendMessage(question?.content ?? choice.label, context)
          }}>{choice.label}</Button>)}
        </div>}
        {lastResult && 'manualTarget' in lastResult && lastResult.manualTarget && <a className="text-sm text-primary underline" href={manualPath(lastResult.manualTarget)}>Mở trang nghiệp vụ</a>}
        {lastResult && lastResult.steps.length > 0 && <details className="text-xs text-muted-foreground">
          <summary>Các bước tra cứu</summary>
          <ul>{lastResult.steps.map((step, index) => <li key={index}>{step.tool} · {step.status === 'ok' ? 'Hoàn tất' : step.status === 'denied' ? 'Không thể thực hiện' : 'Lỗi'}</li>)}</ul>
        </details>}
        {activeCard && <AgentDraftCard key={activeCard.id} draft={activeCard} disabled={busy}
          editingByChat={editingDraft?.id === activeCard.id}
          onEditByChat={isUser ? target => {
            setEditingDraftId(target.id)
            setError(null)
            inputRef.current?.focus()
          } : undefined}
          onStale={() => refresh(n => n + 1)}
          onUncertain={setConfirmUncertain}
          onChange={next => {
            setConfirmUncertain(false)
            if (next) {
              if (isUser) upsertPendingDraft(next)
              else setLocalDraft(next)
            } else {
              removePendingDraft(activeCard.id)
            }
            refresh(n => n + 1)
          }}
          onConfirmed={receipt => {
            removePendingDraft(activeCard.id)
            setConfirmUncertain(false)
            setChosenContext(undefined)
            const text = receipt.type === 'report_handover' ? 'Đã báo bàn giao. Người điều phối sẽ xác nhận.'
              : receipt.type === 'create_contribution' ? 'Đã ghi nhận cam kết góp.'
                : receipt.result.accessLost ? 'Đã trả hồ sơ cho người điều phối.' : 'Đã duyệt và công khai dự án.'
            setMessages(current => [
              ...(receipt.type === 'review_project' && receipt.result.accessLost ? [] : current),
              { role: 'assistant', content: text },
            ])
            setLastResult(null)
            refresh(n => n + 1)
            notifyAgentConfirmed(receipt)
          }} />}
        {busy && <div className="flex items-center gap-2">
          <p className="text-sm text-muted-foreground" role="status">{agentMode ? 'Đang tra cứu…' : 'Trợ lý đang trả lời…'}</p>
          <Button type="button" variant="ghost" size="sm" onClick={() => pending.current?.abort()}>Dừng</Button>
        </div>}
        <div ref={endRef} />
      </div>
      {isMockMode && <p className="border-t px-4 py-2 text-xs text-muted-foreground">Trợ lý cần backend. Hãy chuyển sang chế độ HTTP để trò chuyện.</p>}
      {modelError && <p className="border-t px-4 py-2 text-xs text-destructive" role="alert">Không tải được thông tin model: {modelError}</p>}
      {sessionExpired && <p className="border-t px-4 py-2 text-xs" role="status">Phiên chat đã hết hạn. Bạn có thể bổ sung thông tin rồi tự gửi trong phiên mới.</p>}
      {draftCheckNotice && <p className="border-t px-4 py-2 text-xs" role="status">
        Bản nháp đã rời danh sách chờ. <a href="/me" className="underline">Kiểm tra kết quả tại trang nghiệp vụ</a>.
      </p>}
      {agentMode && editingDraft && <div className="flex items-center justify-between gap-2 border-t bg-muted/60 px-4 py-2 text-xs" role="status">
        <span className="truncate">Đang sửa nháp: <strong>{agentDraftTitle(editingDraft)}</strong></span>
        <button type="button" className="shrink-0 font-medium text-primary underline" disabled={busy} onClick={() => setEditingDraftId(null)}>Thoát sửa nháp</button>
      </div>}
      {agentMode && !editingDraft && chosenContext && <div className="flex items-center gap-2 border-t px-4 pt-2 text-xs">
        <span>Đang dùng ngữ cảnh {chosenContext.kind === 'handover' ? 'bàn giao' : chosenContext.kind === 'verification' ? 'hồ sơ xác minh' : 'dự án'}</span>
        <button type="button" className="text-primary underline" disabled={busy} onClick={() => setChosenContext(undefined)}>Bỏ ngữ cảnh</button>
      </div>}
      {error && <div className="border-t px-4 py-2 text-xs text-destructive" role="alert">
        <p>Không hoàn tất câu trả lời: {error.message}</p>
        <button type="button" className="mr-3 font-medium underline" disabled={busy || !canChat || (!draft.trim() && !retryKey.current) || confirmUncertain} onClick={() => {
          const retry = retryKey.current?.request
          if (retry) {
            void sendMessage(retry.message, retry.context, retry.projectChoice, retry)
            return
          }
          formRef.current?.requestSubmit()
        }}>Thử lại</button>
        <button type="button" className="mr-3 font-medium underline" onClick={() => refresh(n => n + 1)}>Tải lại</button>
        <button type="button" className="mr-3 font-medium underline" disabled={sendUncertain} onClick={() => { setError(null); inputRef.current?.focus() }}>Sửa câu hỏi</button>
        {agentMode && <a className="font-medium underline" href={manualPath(chosenContext?.kind === 'project' ? chosenContext
          : chosenContext?.kind === 'handover' ? { kind: 'dashboard' }
            : user?.role === 'verifier' ? { kind: 'verification_queue' }
              : screenProject ? { kind: 'project', projectId: screenProject } : { kind: 'catalog' })}>Mở trang nghiệp vụ</a>}
      </div>}
      <div className="flex items-center gap-2 border-t px-4 pt-3 text-xs">
        <span className="text-muted-foreground">Model</span>
        <span>{model ? `${model.name} · Ollama${model.available ? '' : ' (chưa cấu hình)'}` : 'Đang tải model…'}</span>
      </div>
      <form ref={formRef} className="flex items-end gap-2 p-3" onSubmit={send}>
        <label htmlFor="chat-question" className="sr-only">Câu hỏi cho trợ lý</label>
        <Textarea
          id="chat-question"
          className="max-h-32 min-h-11 flex-1 resize-none text-sm"
          ref={inputRef}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value)
          }}
          maxLength={1000}
          rows={2}
          placeholder={
            editingDraft ? 'Nhập thay đổi cho bản nháp…' : 'Bạn muốn hỏi gì?'
          }
          disabled={busy || isMockMode || confirmUncertain}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <Button
          type="submit"
          size="icon-lg"
          aria-label="Gửi câu hỏi"
          disabled={
            busy ||
            isMockMode ||
            !canChat ||
            !draft.trim() ||
            confirmUncertain ||
            sendUncertain
          }
        >
          <Send />
        </Button>
      </form>
      <p className="px-4 pb-3 text-[11px] text-muted-foreground">Câu hỏi được gửi tới AI Qwen trên máy chủ của nhóm. Hãy kiểm tra trang dự án; kết quả tìm được có thể chỉ là một phần danh sách.</p>
    </section>}
    {!contextualOnly && <Button type="button" ref={toggleRef} variant="cta" size="xl" className="rounded-full shadow-lg" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-controls="chat-panel" aria-label={open ? 'Đóng trợ lý GOM NẮNG' : 'Mở trợ lý GOM NẮNG'}>
      {open ? <X /> : <><MessageCircle />Hỏi trợ lý</>}
    </Button>}
  </div>
}
