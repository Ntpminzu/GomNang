'use client'

import { useEffect, useState } from 'react'
import type { AgentActionReceipt, AgentContext } from '@gomnang/domain/agent.ts'
import { getAgentModel } from '@/libs/api/chat.ts'
import { isMockMode } from '@/libs/config/env.ts'

export const AGENT_OPEN = 'gomnang:agent-open'
export const AGENT_CONFIRMED = 'gomnang:agent-confirmed'

export type AgentOpenDetail = { context: AgentContext; message: string }

export function openAgent(context: AgentContext, message: string) {
  window.dispatchEvent(new CustomEvent<AgentOpenDetail>(AGENT_OPEN, { detail: { context, message } }))
}

export function notifyAgentConfirmed(receipt: AgentActionReceipt) {
  window.dispatchEvent(new CustomEvent<AgentActionReceipt>(AGENT_CONFIRMED, { detail: receipt }))
}

export function useAgentAvailable(enabled = true) {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    if (!enabled || isMockMode) return
    const controller = new AbortController()
    getAgentModel(controller.signal).then(model => { if (!controller.signal.aborted) setAvailable(!!model?.available) })
      .catch(() => { if (!controller.signal.aborted) setAvailable(false) })
    return () => controller.abort()
  }, [enabled])
  return enabled && available
}
