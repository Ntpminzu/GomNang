import { z } from 'zod'
import { HttpError } from '../../common/errors/http-error.ts'
import { withAbort } from './chat.runtime.ts'
import { providerSignal, readProviderJson } from './chat.transport.ts'
import {
  CLASSIFIER_MODEL,
  type ClassifierClient,
  type ClassifierResult,
} from './chat.guard-types.ts'

const score = z.number().min(0).max(1)
const label = z.enum(['SAFE', 'INJECTION'])
const schema = z.strictObject({
  model: z.literal(CLASSIFIER_MODEL),
  revision: z.string().regex(/^[a-f0-9]{40}$/),
  threshold: z.number().gt(0).lt(1),
  label,
  injectionScore: score,
  windowCount: z.number().int().min(1).max(64),
  turns: z
    .array(
      z.strictObject({
        id: z.string().regex(/^(current|history:[0-7])$/),
        label,
        injectionScore: score,
        windows: z
          .array(
            z.strictObject({
              index: z.number().int().min(0).max(63),
              injectionScore: score,
            })
          )
          .min(1)
          .max(64),
      })
    )
    .min(1)
    .max(9),
})
const invalid = () =>
  new HttpError(
    502,
    'GUARD_OUTPUT_INVALID',
    'Dịch vụ kiểm tra trả kết quả không hợp lệ.'
  )

export function createClassifierClient(
  baseUrl: string,
  expectedRevision: string | null,
  fetchImpl: typeof fetch = fetch
): ClassifierClient {
  return {
    async classify(texts, parent) {
      const signal = providerSignal(parent)
      signal.throwIfAborted()
      let response: Response
      try {
        response = await withAbort(signal, () =>
          fetchImpl(`${baseUrl}/classify`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ texts }),
            signal,
          })
        )
      } catch {
        signal.throwIfAborted()
        throw new HttpError(
          503,
          'GUARD_UNAVAILABLE',
          'Dịch vụ kiểm tra tạm không khả dụng. Vui lòng thử lại.'
        )
      }
      if (!response.ok) {
        void response.body?.cancel().catch(() => {})
        if (response.status === 413)
          throw new HttpError(
            413,
            'GUARD_INPUT_TOO_LARGE',
            'Nội dung kiểm tra quá dài. Bạn hãy rút gọn lịch sử.'
          )
        if (response.status === 429)
          throw new HttpError(
            429,
            'GUARD_BUSY',
            'Trợ lý đang bận. Bạn hãy thử lại sau.'
          )
        throw new HttpError(
          503,
          'GUARD_UNAVAILABLE',
          'Dịch vụ kiểm tra tạm không khả dụng. Vui lòng thử lại.'
        )
      }
      let data: ClassifierResult
      try {
        data = schema.parse(await readProviderJson(response, signal, 65_536))
      } catch {
        signal.throwIfAborted()
        throw invalid()
      }
      const ids = data.turns.map((t) => t.id)
      const toLabel = (s: number) => (s >= data.threshold ? 'INJECTION' : 'SAFE')
      if (
        (expectedRevision !== null && data.revision !== expectedRevision) ||
        new Set(ids).size !== ids.length ||
        ids.length !== texts.length ||
        texts.some((t) => !ids.includes(t.id)) ||
        data.windowCount !== data.turns.reduce((n, t) => n + t.windows.length, 0) ||
        data.injectionScore !==
          Math.max(...data.turns.map((t) => t.injectionScore)) ||
        data.label !== toLabel(data.injectionScore) ||
        data.turns.some(
          (t) =>
            t.label !== toLabel(t.injectionScore) ||
            t.injectionScore !==
              Math.max(...t.windows.map((w) => w.injectionScore)) ||
            t.windows.some((w, i) => w.index !== i)
        )
      )
        throw invalid()
      return data
    },
  }
}
