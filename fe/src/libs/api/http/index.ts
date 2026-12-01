import type { ApiAdapter } from '../contracts.ts'
import { request, type RequestClient } from '../client.ts'
import { projectsHttp } from './projects.ts'
import { verificationHttp } from './verification.ts'
import { contributionsHttp } from './contributions.ts'
import { transparencyHttp } from './transparency.ts'
import { dashboardHttp } from './dashboard.ts'
import { moneyHttp } from './money.ts'
export function createHttpApi(client: RequestClient = request): ApiAdapter {
  return { ...projectsHttp(client), ...verificationHttp(client), ...contributionsHttp(client), ...transparencyHttp(client), ...dashboardHttp(client), ...moneyHttp(client) }
}
export const httpApi = createHttpApi()
