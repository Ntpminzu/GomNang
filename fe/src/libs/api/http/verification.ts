import type { ApiAdapter } from '../contracts.ts'
import type { RequestClient } from '../client.ts'
export function verificationHttp(client: RequestClient): Pick<ApiAdapter, 'getVerificationQueue' | 'submitProject' | 'reviewProject' | 'requestAiAssessment' | 'getVerificationProject' | 'getSubmissionHistory' | 'claimProject' | 'releaseProject' | 'submitEditRequest' | 'listEditRequests' | 'reviewEditRequest'> {
  return {
    getVerificationQueue: (_mode) => client('/api/verification-queue'),
    submitProject: (id, _mode) => client(`/api/projects/${encodeURIComponent(id)}/submit`, { method: 'POST' }),
    reviewProject: (id, input, _mode) => client(`/api/projects/${encodeURIComponent(id)}/review`, { method: 'POST', body: input }),
    // Model chạy trên máy có thể mất cả phút: nới timeout riêng cho lời gọi này.
    requestAiAssessment: (id, input = {}, _mode) => client(`/api/projects/${encodeURIComponent(id)}/ai-assessment`, { method: 'POST', body: input, timeoutMs: 150_000 }),
    getVerificationProject: (id, _mode) => client(`/api/projects/${encodeURIComponent(id)}?view=verification`),
    getSubmissionHistory: (id, _mode) => client(`/api/projects/${encodeURIComponent(id)}/submissions`),
    claimProject: (id, _mode) => client(`/api/projects/${encodeURIComponent(id)}/claim`, { method: 'POST' }),
    submitEditRequest: (projectId, input, _mode) => client(`/api/projects/${encodeURIComponent(projectId)}/edit-requests`, { method: 'POST', body: input }),
    listEditRequests: (_mode) => client('/api/edit-requests?status=pending'),
    reviewEditRequest: (id, input, _mode) => client(`/api/edit-requests/${encodeURIComponent(id)}/review`, { method: 'POST', body: input }),
    releaseProject: async (id, _mode) => {
      await client(`/api/projects/${encodeURIComponent(id)}/release`, { method: 'POST' })
    },
  }
}
