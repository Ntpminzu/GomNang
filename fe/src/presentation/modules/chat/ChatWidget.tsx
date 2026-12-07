'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { getAgentHistory, getPendingInteractions, askAgent, askChat, getAgentModel, getChatModel } from '../../../libs/api/chat.ts'
import { usePathname } from 'next/navigation'
import type { HistoryEvent, PendingInteraction, AgentActionDraft, AgentChatResult, AgentContext, AgentManualTarget } from '@gomnang/domain/agent.ts'
import type { ChatModelInfo } from '@gomnang/domain/types.ts'
import { buildChatHistory, type ChatUiTurn } from '../../../libs/chat-history.ts'
import { toApiError, type ApiError } from '../../../libs/api/errors.ts'
import { isMockMode } from '../../../libs/config/env.ts'
import { MessageCircle, Send, X } from 'lucide-react'
import { Button } from '../../components/ui/button.tsx'
import { Textarea } from '../../components/ui/textarea.tsx'
import { cn } from '../../../libs/utils/cn.ts'
import { useSession } from '../../providers/SessionProvider.tsx'
import { AgentDraftCard } from './AgentDraftCard.tsx'
import { AGENT_OPEN, notifyAgentConfirmed, type AgentOpenDetail } from './agent-context.ts'

function manualPath(target: AgentManualTarget) {
  switch (target.kind) {
    case 'project': return `/projects/${target.projectId}`
    case 'dashboard': return '/me'
    case 'verification_queue': return '/verify'
    default: return '/'
  }
}

export function ChatWidget() {
  const { user } = useSession()
  const pathname = usePathname()
  const [agentMode, setAgentMode] = useState(false)
  const [lastResult, setLastResult] = useState<AgentChatResult | null>(null)
  const [chosenContext, setChosenContext] = useState<AgentContext>()
  const [conversationId, setConversationId] = useState<string>()
  const [actionDraft, setActionDraft] = useState<AgentActionDraft | null>(null)
  const [confirmUncertain, setConfirmUncertain] = useState(false)
  const acknowledged = useRef(new Set<string>())
  const [archive, setArchive] = useState<HistoryEvent[]>([])
  const [waiting, setWaiting] = useState<PendingInteraction[]>([])
  const [selected, setSelected] = useState<string>()
  const [selectedVersion, setSelectedVersion] = useState<number>()
  const [older, setOlder] = useState<string | null>(null)
  const [archiveError, setArchiveError] = useState('')
  const [revision, refresh] = useState(0)
  const historyAbort = useRef<AbortController | null>(null)
  const loadingOlder = useRef(false)
  const retryKey = useRef<{ text: string; id: string } | undefined>(undefined)
  const pending = useRef<AbortController | null>(null)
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
  const endRef = useRef<HTMLDivElement>(null)
  const formRef = useRef<HTMLFormElement>(null)

  const personal = open && user?.role === 'user' && !isMockMode
  useEffect(() => {
    if (!personal) return
    const controller = new AbortController()
    historyAbort.current = controller
    Promise.all([getAgentHistory(undefined, controller.signal), getPendingInteractions(controller.signal)]).then(([page, jobs]) => {
      if (controller.signal.aborted) return
      for (const item of page.items) acknowledged.current.add(item.id)
      setArchive(page.items); setOlder(page.nextCursor); setWaiting(jobs); setArchiveError('')
      if (!loadingOlder.current) requestAnimationFrame(() => endRef.current?.scrollIntoView({ block: 'end' }))
    }).catch(reason => { if (!controller.signal.aborted) setArchiveError(toApiError(reason).message) })
    return () => controller.abort()
  }, [personal, user?.id, revision])
  useEffect(() => {
    if (!personal || !archive.length) return
    const expiries = archive.flatMap(item => item.expiresAt ? [Date.parse(item.expiresAt)] : [])
    if (!expiries.length) return
    const timer = setTimeout(() => {
      setArchive(items => items.filter(item => !item.expiresAt || Date.parse(item.expiresAt) > Date.now()))
      setActionDraft(null);setSelected(undefined);setLastResult(null)
      refresh(value => value + 1)
    }, Math.min(2_147_483_647, Math.max(1, Math.min(...expiries) - Date.now())))
    return () => clearTimeout(timer)
  }, [personal, archive])
  async function loadOlder() {
    const controller = historyAbort.current, box = endRef.current?.parentElement
    if (!older || !controller || controller.signal.aborted || loadingOlder.current || !box) return
    loadingOlder.current = true
    try {
      const page = await getAgentHistory(older, controller.signal)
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
    pending.current?.abort()
    pending.current = null
    acknowledged.current.clear()
    setArchive([]); setWaiting([]); setSelected(undefined); setOlder(null); setArchiveError(''); retryKey.current = undefined
    setMessages([])
    setDraft('')
    setBusy(false)
    setError(null)
    setLastResult(null)
    setChosenContext(undefined)
    setConversationId(undefined)
    setActionDraft(null)
    setConfirmUncertain(false)
    return () => { pending.current?.abort() }
  }, [user?.id])
  useEffect(() => {
    function openFromScreen(event: Event) {
      if (pending.current) return
      const { context, message } = (event as CustomEvent<AgentOpenDetail>).detail
      setSelected(undefined); setActionDraft(null)
      setChosenContext(context)
      setDraft(message)
      setOpen(true)
      setError(null)
    }
    window.addEventListener(AGENT_OPEN, openFromScreen)
    return () => window.removeEventListener(AGENT_OPEN, openFromScreen)
  }, [])
  useEffect(() => { setChosenContext(undefined) }, [pathname])
  useEffect(() => {
    if (!open || isMockMode) return
    let active = true
    const request = new AbortController()
    getAgentModel(request.signal).then(async (agent) => {
      if (!active) return
      const info = agent ?? await getChatModel()
      if (active) { setModel(info); setAgentMode(!!agent); setModelError(null) }
    })
      .catch((err) => { if (active) setModelError(toApiError(err).message) })
    return () => { active = false; request.abort() }
  }, [open])

  const canChat = model?.available

  async function sendMessage(message: string, context?: AgentContext, chosenId = selected, resolvesRequestId?: string) {
    if (!message.trim() || pending.current || isMockMode || !canChat || confirmUncertain) return
    const controller = new AbortController()
    pending.current = controller
    const history = buildChatHistory(messages)
    setDraft('')
    setError(null)
    setMessages((current) => [...current, { role: 'user', content: message }])
    setBusy(true)
    try {
      if (agentMode) {
        const key = retryKey.current?.text === message ? retryKey.current.id : crypto.randomUUID()
        retryKey.current = { text: message, id: key }
        const answer = await askAgent({
          message, history, context: context ?? chosenContext ?? (screenProject && user?.role === 'user' ? { kind: 'project', projectId: screenProject } : undefined),
          selectedDraft: actionDraft && (!personal || (!resolvesRequestId && chosenId === selected && selected) || /^(sửa|đổi|chỉnh|cập nhật)/iu.test(message.trim())) ? { id: actionDraft.id, version: actionDraft.version } : undefined,
          conversationId, ...(personal ? { clientMessageId: key, interactionId: chosenId, expectedInteractionVersion: chosenId ? (chosenId === selected ? selectedVersion : waiting.find(job => job.interactionId === chosenId)?.version) : undefined, resolvesRequestId } : {}),
        }, controller.signal)
        controller.signal.throwIfAborted()
        setConversationId(answer.conversationId)
        retryKey.current = undefined
        setSelected(undefined)
        if (personal && answer.kind !== 'action_draft') setActionDraft(null)
        setLastResult(answer)
        setChosenContext(previous => previous?.kind === 'verification' && previous.decision ? {
          kind: 'verification', projectId: previous.projectId, expectedSubmissionNo: previous.expectedSubmissionNo,
        } : previous)
        if (answer.kind === 'action_draft') setActionDraft(answer.draft)
        setMessages(current => [...current.slice(0, -1), { role: 'user', content: message, eventId: answer.runId + ':0' }, {
          eventId: answer.runId + ':1', role: 'assistant', content: answer.message, sources: answer.sources,
          status: answer.kind === 'refused' || answer.kind === 'clarification' ? answer.kind : 'answered',
          reasonCode: 'reasonCode' in answer ? answer.reasonCode : undefined,
        }])
        if (personal) refresh(n => n + 1)
      } else {
        const answer = await askChat(message, history, controller.signal)
        controller.signal.throwIfAborted()
        setMessages((current) => [...current, { role: 'assistant', content: answer.reply, modelName: answer.generatedByModel ? model?.name : undefined, sources: answer.sources, status: answer.status, reasonCode: answer.reasonCode }])
      }
    } catch (err) {
      if (pending.current !== controller) return
      setMessages((current) => current.slice(0, -1))
      setDraft(message)
      if (controller.signal.aborted) retryKey.current = undefined
      if (!controller.signal.aborted) {
        const failure = toApiError(err)
        if (failure.code === 'AGENT_CONVERSATION_NOT_FOUND') {
          setConversationId(undefined)
          setMessages([])
        }
        if (!['NETWORK_ERROR', 'TIMEOUT'].includes(failure.code)) retryKey.current = undefined
        if (failure.code === 'AGENT_INTERACTION_CHANGED') { setSelected(undefined); setActionDraft(null); refresh(n => n + 1) }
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

  return <div className="fixed right-4 bottom-4 z-50 flex flex-col items-end gap-3">
    {open && <section className="flex max-h-[min(640px,calc(100dvh-6rem))] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border bg-card shadow-xl" id="chat-panel" aria-label="Trợ lý GOM NẮNG">
      <div className="flex items-center justify-between gap-2 border-b bg-primary px-4 py-3 text-primary-foreground">
        <div><strong className="block text-sm">Trợ lý GOM NẮNG</strong><small className="text-xs opacity-85">Hỗ trợ thông tin dự án</small></div>
        <Button type="button" variant="ghost" size="icon" className="text-primary-foreground hover:bg-white/15 hover:text-primary-foreground" onClick={() => { setOpen(false); toggleRef.current?.focus() }} aria-label="Đóng trợ lý"><X /></Button>
      </div>
      {(user?.role === 'user' || user?.role === 'verifier') && !isMockMode &&
        <p className="border-b px-4 py-2 text-xs text-muted-foreground">Nội dung được lưu 90 ngày từ tin cuối của mỗi phiên. Admin có thể mở nội dung để kiểm tra chất lượng.</p>}
      <div onScroll={event => { if (personal && event.currentTarget.scrollTop === 0) void loadOlder() }} className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite" aria-relevant="additions text">
        {personal && archiveError && <button type="button" onClick={() => refresh(n => n + 1)}>{archiveError} · Tải lại lịch sử</button>}
        {personal && older && <button type="button" onClick={loadOlder}>Xem tin cũ hơn</button>}
        {personal && archive.map(item => <div key={item.id} className={cn('max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap', item.role === 'user' ? 'ml-auto bg-primary text-primary-foreground' : 'bg-muted')}>{item.text}
          {(item.sources ?? messages.find(turn => turn.eventId === item.id)?.sources)?.map(source => <a className="block underline" key={source.id} href={source.url}>{source.citation} {source.title}</a>)}
          {item.resolution?.choices.filter(choice => waiting.some(job => job.interactionId === choice.id)).map(choice => <Button key={choice.id} disabled={busy} variant="outline" size="sm"
            onClick={() => void sendMessage(item.resolution!.message, undefined, choice.id, item.resolution!.requestId)}>{waiting.find(job => job.interactionId === choice.id)?.prompt ?? choice.label}</Button>)}</div>)}
        {messages.length === 0 && !archive.length && <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">Xin chào! Bạn có thể hỏi cách tạo dự án, đóng góp hoặc tìm dự án công khai.</p>}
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
        {personal && waiting.filter(job => job.draft?.id !== actionDraft?.id || !job.draft).map(job => <Button key={job.interactionId} variant="outline" size="sm" disabled={busy} onClick={() => {
          setSelected(job.interactionId); setSelectedVersion(job.version); setActionDraft(job.draft ?? null); setLastResult(null); inputRef.current?.focus()
        }}>{job.interactionId === selected ? 'Đang trả lời' : 'Tiếp tục'} · {job.prompt.slice(0, 65)}</Button>)}
        {personal && selected && waiting.find(job => job.interactionId === selected)?.choices?.map(choice => <Button key={choice.id} disabled={busy}
          onClick={() => void sendMessage(choice.label, { kind: 'project', projectId: choice.id }, selected)}>{choice.label}</Button>)}
        {lastResult?.kind === 'clarification' && lastResult.choices?.map(choice => <Button key={choice.id} type="button" variant="outline" disabled={busy} onClick={() => {
          const context = { kind: 'project', projectId: choice.id } as const
          setChosenContext(context)
          const question = [...messages].reverse().find(message => message.role === 'user')
          void sendMessage(question?.content ?? choice.label, context, lastResult.interactionId)
        }}>{choice.label}</Button>)}
        {lastResult && 'manualTarget' in lastResult && lastResult.manualTarget && <a className="text-sm text-primary underline" href={manualPath(lastResult.manualTarget)}>Mở trang nghiệp vụ</a>}
        {lastResult && lastResult.steps.length > 0 && <details className="text-xs text-muted-foreground">
          <summary>Các bước tra cứu</summary>
          <ul>{lastResult.steps.map((step, index) => <li key={index}>{step.tool} · {step.status === 'ok' ? 'Hoàn tất' : step.status === 'denied' ? 'Không thể thực hiện' : 'Lỗi'}</li>)}</ul>
        </details>}
        {actionDraft && <AgentDraftCard key={`${actionDraft.id}:${actionDraft.version}`} draft={actionDraft} disabled={busy}
          onUncertain={setConfirmUncertain} onChange={next => { setActionDraft(next); setConfirmUncertain(false); refresh(n => n + 1) }}
          onConfirmed={receipt => {
            setActionDraft(null)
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
      {agentMode && chosenContext && <div className="flex items-center gap-2 border-t px-4 pt-2 text-xs">
        <span>Đang dùng ngữ cảnh {chosenContext.kind === 'handover' ? 'bàn giao' : chosenContext.kind === 'verification' ? 'hồ sơ xác minh' : 'dự án'}</span>
        <button type="button" className="text-primary underline" disabled={busy} onClick={() => setChosenContext(undefined)}>Bỏ ngữ cảnh</button>
      </div>}
      {error && <div className="border-t px-4 py-2 text-xs text-destructive" role="alert">
        <p>Không hoàn tất câu trả lời: {error.message}</p>
        <button type="button" className="mr-3 font-medium underline" disabled={busy || !canChat || !draft.trim() || confirmUncertain} onClick={() => formRef.current?.requestSubmit()}>Thử lại</button>
        <button type="button" className="mr-3 font-medium underline" onClick={() => { setError(null); inputRef.current?.focus() }}>Sửa câu hỏi</button>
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
        <Textarea id="chat-question" className="max-h-32 min-h-11 flex-1 resize-none text-sm" ref={inputRef} value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={1000} rows={2} placeholder="Bạn muốn hỏi gì?" disabled={busy || isMockMode || confirmUncertain} onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit() }
        }} />
        <Button type="submit" size="icon-lg" aria-label="Gửi câu hỏi" disabled={busy || isMockMode || !canChat || !draft.trim() || confirmUncertain}><Send /></Button>
      </form>
      <p className="px-4 pb-3 text-[11px] text-muted-foreground">Câu hỏi được gửi tới AI Qwen trên máy chủ của nhóm. Hãy kiểm tra trang dự án; kết quả tìm được có thể chỉ là một phần danh sách.</p>
    </section>}
    <Button type="button" ref={toggleRef} variant="cta" size="xl" className="rounded-full shadow-lg" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-controls="chat-panel" aria-label={open ? 'Đóng trợ lý GOM NẮNG' : 'Mở trợ lý GOM NẮNG'}>
      {open ? <X /> : <><MessageCircle />Hỏi trợ lý</>}
    </Button>
  </div>
}
