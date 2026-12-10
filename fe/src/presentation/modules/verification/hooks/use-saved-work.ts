'use client'

import { useMemo, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import type { DemoMode } from '@/libs/api/index.ts'

type WorkKind = 'project' | 'change'
const EMPTY = '[]'
const WORK_UPDATED = 'gomnang:verification-work-updated'

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange)
  window.addEventListener(WORK_UPDATED, onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(WORK_UPDATED, onChange)
  }
}

function read(key: string) {
  try { return localStorage.getItem(key) ?? EMPTY } catch { return EMPTY }
}

function parse(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw)
    if (Array.isArray(value)) return [...new Set(value.filter((id): id is string => typeof id === 'string' && !!id))]
  } catch { /* A malformed value starts with an empty list. */ }
  return []
}

export function useSavedWork(userId: string, mode: DemoMode, kind: WorkKind) {
  const key = `gomnang.verificationWork.v1:${encodeURIComponent(userId)}:${mode}:${kind}`
  const raw = useSyncExternalStore(subscribe, () => read(key), () => EMPTY)
  const ids = useMemo(() => parse(raw), [raw])

  function write(next: string[], interactive: boolean) {
    try {
      localStorage.setItem(key, JSON.stringify(next))
      window.dispatchEvent(new Event(WORK_UPDATED))
    } catch {
      if (interactive) toast.error('Không thể cập nhật việc đã lưu trong trình duyệt này.')
    }
  }

  function setSaved(id: string, saved: boolean) {
    const current = parse(read(key))
    if (current.includes(id) === saved) return
    write(saved ? [id, ...current] : current.filter((entry) => entry !== id), true)
  }

  function removeUnavailable(removedIds: string[]) {
    if (!removedIds.length) return
    const current = parse(read(key))
    const removed = new Set(removedIds)
    const remaining = current.filter((id) => !removed.has(id))
    if (current.length !== remaining.length) write(remaining, false)
  }

  return { ids, setSaved, removeUnavailable }
}
