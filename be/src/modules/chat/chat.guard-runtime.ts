import { HttpError } from '../../common/errors/http-error.ts'
export type GuardRuntimeOptions = {
  classifierMs: number
  judgeMs: number
  totalMs: number
  queueWaitMs: number
  capacity: number
  queueCapacity: number
}
// Measured 16GB profiles: dense 33-window classifier 21.75s, CPU cold guard 11.11s.
// See services/prompt-guard/runtime-profiles.json; these are bounds, not a latency SLA.
export const DEFAULT_GUARD_RUNTIME: GuardRuntimeOptions = {
  classifierMs: 35_000,
  judgeMs: 20_000,
  totalMs: 70_000,
  queueWaitMs: 15_000,
  capacity: 1,
  queueCapacity: 2,
}
export const guardTimeout = () =>
  new HttpError(
    504,
    'GUARD_TIMEOUT',
    'Kiểm tra nội dung quá thời gian chờ. Bạn hãy thử lại.'
  )
export function guardDeadline(ms: number, parent?: AbortSignal) {
  const controller = new AbortController()
  const abort = () => controller.abort(parent?.reason)
  if (parent?.aborted) abort()
  else parent?.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(() => controller.abort(guardTimeout()), ms)
  return {
    signal: controller.signal,
    dispose() {
      clearTimeout(timer)
      parent?.removeEventListener('abort', abort)
    },
  }
}

export function guardFailure(error: unknown, signal?: AbortSignal): HttpError {
  const value = signal?.aborted ? signal.reason : error
  if (
    value instanceof HttpError &&
    [
      'GUARD_UNAVAILABLE',
      'GUARD_OUTPUT_INVALID',
      'GUARD_TIMEOUT',
      'GUARD_INPUT_TOO_LARGE',
      'GUARD_BUSY',
      'CHAT_TIMEOUT',
      'CHAT_CANCELLED',
    ].includes(value.code)
  ) {
    // No provider message/details are forwarded.
    return new HttpError(
      value.status,
      value.code,
      value.code === 'GUARD_TIMEOUT'
        ? guardTimeout().message
        : 'Kiểm tra nội dung chưa hoàn tất. Bạn hãy thử lại.'
    )
  }
  if (signal?.aborted)
    return new HttpError(499, 'CHAT_CANCELLED', 'Yêu cầu đã bị hủy.')
  return new HttpError(
    503,
    'GUARD_UNAVAILABLE',
    'Dịch vụ kiểm tra tạm không khả dụng. Bạn hãy thử lại.'
  )
}
/** FIFO per application. HTTP cancellation cannot release the classifier service's CPU slot. */
export function guardAdmission(options: GuardRuntimeOptions) {
  let active = 0
  const waiting: { start(): void }[] = []
  function release() {
    active--
    waiting.shift()?.start()
  }
  return {
    acquire(signal: AbortSignal): Promise<() => void> {
      signal.throwIfAborted()
      if (active < options.capacity) {
        active++
        return Promise.resolve(release)
      }
      if (waiting.length >= options.queueCapacity)
        return Promise.reject(
          new HttpError(429, 'GUARD_BUSY', 'Trợ lý đang bận. Bạn hãy thử lại sau.')
        )
      return new Promise((resolve, reject) => {
        const cancel = () => {
          const index = waiting.indexOf(item)
          if (index >= 0) waiting.splice(index, 1)
          cleanup()
          reject(signal.reason)
        }
        const timer = setTimeout(() => {
          const index = waiting.indexOf(item)
          if (index >= 0) waiting.splice(index, 1)
          cleanup()
          reject(guardTimeout())
        }, options.queueWaitMs)
        const cleanup = () => {
          clearTimeout(timer)
          signal.removeEventListener('abort', cancel)
        }
        const item = {
          start() {
            cleanup()
            active++
            resolve(release)
          },
        }
        waiting.push(item)
        signal.addEventListener('abort', cancel, { once: true })
      })
    },
  }
}
