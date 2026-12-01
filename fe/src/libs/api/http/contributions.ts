import type { ApiAdapter } from '../contracts.ts'
import type { RequestClient } from '../client.ts'
export function contributionsHttp(client: RequestClient): Pick<ApiAdapter, 'recordOwnContribution' | 'commitContribution' | 'transitionContribution'> {
  return {
    recordOwnContribution: (id, input, proof) => {
      const query = new URLSearchParams({ needItemId: input.needItemId, quantity: String(input.quantity) })
      return client(`/api/projects/${encodeURIComponent(id)}/owner-contributions?${query}`, {
        method: 'POST', headers: { 'Idempotency-Key': input.idempotencyKey },
        ...(proof ? { file: { blob: proof, name: 'chung-tu' } } : {}),
      })
    },
    commitContribution: (id, input, _mode) => client(`/api/projects/${encodeURIComponent(id)}/contributions`, { method: 'POST', body: input }),
    transitionContribution: (id, input, _mode) => client(`/api/contributions/${encodeURIComponent(id)}/transition`, { method: 'POST', body: input })
  }
}
