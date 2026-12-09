import type { ApiAdapter } from '../contracts.ts'
import type { RequestClient } from '../client.ts'

/** Khoản tiền (TC-01 → TC-08). Đường dẫn theo đề xuất contract nhóm 3 trong docs/api-contract.md. */
export function moneyHttp(client: RequestClient): Pick<ApiAdapter, 'submitMoney' | 'resubmitMoney' | 'getOwnerContributionProof' | 'actOnMoney' | 'listProjectMoney' | 'listMyMoney' | 'getMoneyHistory'> {
  const one = (id: string) => `/api/money-contributions/${encodeURIComponent(id)}`
  const project = (id: string) => `/api/projects/${encodeURIComponent(id)}`
  return {
    submitMoney: (projectId, metadata, image, idempotencyKey, _mode) =>
      client(`${project(projectId)}/money-contributions`, { method: 'POST', form: multipart(metadata, image), headers: { 'Idempotency-Key': idempotencyKey }, timeoutMs: 60_000 }),
    resubmitMoney: (id, metadata, image, _mode) => client(`${one(id)}/proofs`, { method: 'POST', form: multipart(metadata, image), timeoutMs: 60_000 }),
    getOwnerContributionProof: (id, _mode) =>
      client(`/api/owner-contributions/${encodeURIComponent(id)}/proof`, { responseType: 'blob', timeoutMs: 60_000 }),
    actOnMoney: (id, input, _mode) => client(one(id), { method: 'PATCH', body: input }),
    listProjectMoney: (projectId, _mode) => client(`${project(projectId)}/money-contributions?status=submitted,needs_info`),
    listMyMoney: (_mode) => client('/api/me/money-contributions'),
    getMoneyHistory: (projectId, _mode) => client(`${project(projectId)}/money-history`),
  }
}

/** Part `metadata` (JSON) + part `image` như kế hoạch SCRUM-45. */
function multipart(metadata: object, image: { blob: Blob; name: string }) {
  const form = new FormData()
  form.append('metadata', JSON.stringify(metadata))
  form.append('image', image.blob, image.name)
  return form
}
