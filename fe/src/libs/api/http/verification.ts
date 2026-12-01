import type { ApiAdapter } from '../contracts.ts'
import type { RequestClient } from '../client.ts'
export function verificationHttp(client: RequestClient): Pick<ApiAdapter, 'getVerificationQueue' | 'submitProject' | 'reviewProject' | 'requestAiAssessment' | 'getVerificationProject' | 'getSubmissionHistory' | 'claimProject' | 'releaseProject' | 'submitChangeRequest' | 'listChangeRequests' | 'withdrawChangeRequest' | 'listPendingChangeRequests' | 'reviewChangeRequest'> {
  return {
    getVerificationQueue: (_mode) => client('/api/verification-queue'),
    submitProject: (id, _mode) => client(`/api/projects/${encodeURIComponent(id)}/submit`, { method: 'POST' }),
    reviewProject: (id, input, _mode) => client(`/api/projects/${encodeURIComponent(id)}/review`, { method: 'POST', body: input }),
    // Model chạy trên máy có thể mất cả phút: nới timeout riêng cho lời gọi này.
    requestAiAssessment: (id, input = {}, _mode) => client(`/api/projects/${encodeURIComponent(id)}/ai-assessment`, { method: 'POST', body: input, timeoutMs: 150_000 }),
    getVerificationProject: (id, _mode) => client(`/api/projects/${encodeURIComponent(id)}?view=verification`),
    getSubmissionHistory: (id, _mode) => client(`/api/projects/${encodeURIComponent(id)}/submissions`),
    claimProject: (id, input, _mode) => client(`/api/projects/${encodeURIComponent(id)}/claim`, { method: 'POST', body: input }),
    submitChangeRequest: (projectId, input, _mode) => client(`${changes(projectId)}`, { method: 'POST', body: input }),
    listChangeRequests: (projectId, _mode) => client(changes(projectId)),
    withdrawChangeRequest: (projectId, requestId, _mode) => client(`${changes(projectId)}/${encodeURIComponent(requestId)}/withdraw`, { method: 'POST', body: {} }),
    listPendingChangeRequests: (_mode) => client('/api/verification-change-requests?status=pending'),
    reviewChangeRequest: (projectId, requestId, input, _mode) => client(`${changes(projectId)}/${encodeURIComponent(requestId)}/review`, { method: 'POST', body: input }),
    releaseProject: (id, input, _mode) => client(`/api/projects/${encodeURIComponent(id)}/release`, { method: 'POST', body: input }),
  }
}

const changes = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/change-requests`
