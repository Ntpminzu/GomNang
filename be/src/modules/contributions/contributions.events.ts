import type { RequestHandler } from 'express'
import { HttpError } from '../../common/errors/http-error.ts'
import { idOf } from '../../common/middleware/validation.ts'
import type { ContributionChange, ContributionsDeps, ContributionStreamAccess } from './contributions.types.ts'

// shortcut: events live in one process; use a shared broker before running multiple BE instances.
export function createContributionEvents() {
  const listeners = new Map<string, Set<(change: ContributionChange) => void>>()
  return {
    subscribe(projectId: string, listener: (change: ContributionChange) => void) {
      const key = projectId.toLowerCase() // PostgreSQL UUID equality is case-insensitive.
      const group = listeners.get(key) ?? new Set<(change: ContributionChange) => void>()
      group.add(listener)
      listeners.set(key, group)
      return () => { group.delete(listener); if (!group.size) listeners.delete(key) }
    },
    publish(projectId: string, change: ContributionChange = { kind: 'changed' }) {
      for (const listener of listeners.get(projectId.toLowerCase()) ?? []) {
        try { listener(change) } catch { /* A disconnected reader must not fail a committed write. */ }
      }
    },
  }
}
export type ContributionEvents = ReturnType<typeof createContributionEvents>

export function contributionEvents(deps: ContributionsDeps, authorizeView: (header: string | undefined, projectId: string) => Promise<ContributionStreamAccess>): RequestHandler {
  return async (req, res) => {
    const projectId = idOf(res)
    const authorize = () => authorizeView(req.get('authorization'), projectId)
    if (res.destroyed) return
    let closed = false
    let initialized = false
    let checking = false
    let pending = false
    let pendingHide = false
    let hideVersion = 0
    let rotationDue = false
    let heartbeat: ReturnType<typeof setInterval> | undefined
    let rotation: ReturnType<typeof setTimeout> | undefined
    let unsubscribe: (() => void) | undefined
    const cleanup = () => {
      clearInterval(heartbeat)
      clearTimeout(rotation)
      unsubscribe?.()
      res.off('close', close)
      res.off('error', close)
    }
    const close = () => {
      if (closed) return
      closed = true
      cleanup()
      if (!res.destroyed) res.end()
    }
    const send = (event: string) => {
      if (closed) return
      try {
        if (!res.write(`event: ${event}\ndata: ${JSON.stringify({ projectId })}\n\n`)) close()
      } catch { close() }
    }
    const authorizeAfterHide = async () => {
      while (!closed) {
        const version = hideVersion
        const access = await authorize()
        // An account read from before a newly arrived hide may contain a stale role.
        // Start a fresh authentication after that notification before consuming it.
        if (version === hideVersion) return access
      }
    }
    const check = async (changed: boolean) => {
      pending ||= changed
      if (checking || closed) return
      checking = true
      try {
        do {
          const notify = pending
          pending = false
          const access = await authorizeAfterHide()
          if (closed || !access) return
          // Restore/changed cannot erase an earlier hide while authorization was waiting.
          if (pendingHide && !access.canRetainOnHide) { send('access-lost'); close(); return }
          pendingHide = false
          if (rotationDue) { send('reconnect'); close(); return }
          send(notify ? 'contributions-changed' : 'heartbeat')
        } while (pending && !closed)
      } catch (error) {
        if (error instanceof HttpError && error.status === 401) send('auth-required')
        else if (error instanceof HttpError && error.status === 404) send('access-lost')
        close()
      } finally { checking = false }
    }
    res.on('close', close)
    res.on('error', close)
    // Subscribe before the first DB/session await, including cleanup on HTTP errors.
    unsubscribe = deps.events?.subscribe(projectId, (change) => {
      if (change.kind === 'project-hidden') hideVersion++
      pendingHide ||= change.kind === 'project-hidden'
      pending = true
      if (initialized) void check(true)
    })
    try {
      const access = await authorizeAfterHide()
      if (closed || !access) return
      if (pendingHide && !access.canRetainOnHide) throw new HttpError(404, 'PROJECT_NOT_FOUND', 'Không tìm thấy dự án.')
      pendingHide = false
      pending = false // ready tells the client to fetch the current snapshot.
    } catch (error) {
      if (closed) return
      closed = true
      cleanup()
      throw error // No SSE headers yet: Express must still send the normal HTTP error.
    }
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    })
    res.flushHeaders()
    initialized = true
    heartbeat = setInterval(() => { void check(false) }, 15_000)
    rotation = setTimeout(() => { rotationDue = true; void check(false) }, 60_000)
    send('ready')
  }
}
