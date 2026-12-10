import type { ApiAdapter } from '../contracts.ts'
import type { RequestClient } from '../client.ts'
export function projectsHttp(client: RequestClient): Pick<ApiAdapter, 'listProjects' | 'getProject' | 'listProvinces' | 'listProvinceWards' | 'createProject' | 'updateProject' | 'deleteProject' | 'startProject' | 'completeProject' | 'cancelProject'> {
  return {
    listProjects: (query = {}, _mode) => {
      const params = new URLSearchParams(Object.entries(query).flatMap(([key, value]) => (value === undefined || value === '' ? [] : [[key, String(value)]])))
      return client(`/api/projects${params.size ? `?${params}` : ''}`)
    },
    getProject: (id, _mode, options) => client(`/api/projects/${encodeURIComponent(id)}`, options),
    listProvinces: () => client('/api/locations/provinces', { anonymous: true }),
    listProvinceWards: (provinceCode) => client(`/api/locations/provinces/${encodeURIComponent(provinceCode)}/wards`, { anonymous: true }),
    createProject: (input, _mode) => client('/api/projects', { method: 'POST', body: input }),
    updateProject: (id, input, _mode) => client(`/api/projects/${encodeURIComponent(id)}`, { method: 'PUT', body: input }),
    deleteProject: async (id, _mode) => {
      await client(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' })
    },
    startProject: (id, _mode) => client(`/api/projects/${encodeURIComponent(id)}/start`, { method: 'POST' }),
    completeProject: (id, input, _mode) => client(`/api/projects/${encodeURIComponent(id)}/complete`, { method: 'POST', body: input }),
    cancelProject: (id, input, _mode) => client(`/api/projects/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: input })
  }
}
