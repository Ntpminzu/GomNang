import type { ApiAdapter } from '../contracts.ts'
import type { RequestClient } from '../client.ts'

/** Khoản tiền (TC-01 → TC-08). Đường dẫn theo đề xuất contract nhóm 3 trong docs/api-contract.md. */
export function moneyHttp(client: RequestClient): Pick<ApiAdapter, 'uploadMoneyProof' | 'submitMoney' | 'resubmitMoney' | 'uploadPublicImage' | 'actOnMoney' | 'listProjectMoney' | 'listMyMoney' | 'getMoneyHistory'> {
  const one = (id: string) => `/api/money-contributions/${encodeURIComponent(id)}`
  const project = (id: string) => `/api/projects/${encodeURIComponent(id)}`
  return {
    uploadMoneyProof: (projectId, blob, name, _mode) => client(`${project(projectId)}/money-proofs`, { method: 'POST', file: { blob, name }, timeoutMs: 60_000 }),
    submitMoney: (projectId, input, _mode) => client(`${project(projectId)}/money-contributions`, { method: 'POST', body: input }),
    resubmitMoney: (id, input, _mode) => client(`${one(id)}/proofs`, { method: 'POST', body: input }),
    uploadPublicImage: (id, blob, name, _mode) => client(`${one(id)}/public-image`, { method: 'POST', file: { blob, name }, timeoutMs: 60_000 }),
    actOnMoney: (id, input, _mode) => client(one(id), { method: 'PATCH', body: input }),
    listProjectMoney: (projectId, _mode) => client(`${project(projectId)}/money-contributions?status=submitted,needs_info`),
    listMyMoney: (_mode) => client('/api/me/money-contributions'),
    getMoneyHistory: (projectId, _mode) => client(`${project(projectId)}/money-history`),
  }
}
