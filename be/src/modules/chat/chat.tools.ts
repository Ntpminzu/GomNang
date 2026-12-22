import { z } from 'zod'
import { resolveLegacyAddress, resolveSearchLocation } from '@gomnang/domain/administrative-areas.ts'
import { PAGE_SIZE } from '@gomnang/domain/catalog.ts'
import { buildDashboard } from '@gomnang/domain/dashboard.ts'
import { isPublicProject } from '@gomnang/domain/public-projects.ts'
import { allowedTransitions, canVerifyProject } from '@gomnang/domain/rules.ts'
import { CONTRIBUTION_STATUS_LABEL, NEED_KINDS, STATUS_LABEL, type ChatSource, type ProjectSummary, type UserRow } from '@gomnang/domain/types.ts'
import { MONEY_CONTRIBUTION_LABEL } from '@gomnang/domain/money-contributions.ts'
import type { AgentActionDraft, AgentChatRequest, AgentRole, AgentTool } from '@gomnang/domain/agent.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import type { Db } from '../../infrastructure/database/client.ts'
import * as projects from '../projects/projects.repository.ts'
import * as dashboard from '../dashboard/dashboard.repository.ts'
import * as contributions from '../contributions/contributions.repository.ts'
import * as verification from '../verification/verification.repository.ts'
import { listProjects } from '../projects/projects.service.ts'
import { filterSafeChatSources, type IndexedChatSource } from './chat.guard.ts'
import { sourcesStillPublic } from './chat.repository.ts'
import { retrieve } from './chat.retrieval.ts'
import type { ChatEmbedder } from './chat.embedding.ts'
import type { AgentGuardScope } from './chat.guard-types.ts'

const id = z.uuid()
const keyword = z.string().trim().min(1).max(100)
const definitions = {
  searchKnowledge: { roles: ['guest', 'user', 'verifier', 'admin'], read: true,
    description: 'Tìm hướng dẫn và nội dung công khai. Đối số query là cụm từ tìm kiếm tiếng Việt.',
    schema: z.strictObject({ query: z.string().trim().min(1).max(1000) }) },
  findProjects: { roles: ['user'], read: true,
    description: "Tìm tối đa năm dự án công khai theo các bộ lọc được hỗ trợ. Dùng location cho địa danh, keyword cho tên hoặc chủ đề dự án và needKind cho loại nhu cầu. Chỉ gửi bộ lọc có thông tin rõ ràng. Với câu tìm dự án ở một địa danh, dùng location dù câu có cụm “đang diễn ra”. Tìm dự án ở Đà Nẵng dùng {\"location\":\"Đà Nẵng\"}. Tìm dự án về tủ sách dùng {\"keyword\":\"tủ sách\"}. Tìm dự án cần tình nguyện viên dùng {\"needKind\":\"labor\"}.",
    schema: z.strictObject({ keyword: keyword.describe('Tên hoặc chủ đề dự án.').optional(), location: keyword.describe('Địa danh người dùng nêu; ví dụ Đà Nẵng.').optional(), needKind: z.enum(NEED_KINDS).describe('Loại nhu cầu: money tiền; goods vật phẩm; labor công sức hoặc tình nguyện viên; skill kỹ năng; venue địa điểm tổ chức.').optional() }) },
  getProjectProgress: { roles: ['user'], read: true,
    description: 'Đọc mục tiêu và số lượng đã xác nhận của một dự án. Dùng projectId từ ngữ cảnh hoặc kết quả tìm dự án.',
    schema: z.strictObject({ projectId: id }) },
  getMyContributions: { roles: ['user'], read: true,
    description: 'Xem các khoản góp của người đang đăng nhập và trạng thái bàn giao.',
    schema: z.strictObject({ projectId: id.optional(), status: keyword.optional(), from: z.iso.date().optional(), to: z.iso.date().optional() }) },
  prepareContribution: { roles: ['user'], read: false,
    description: 'Chuẩn bị nháp góp vật phẩm hoặc công sức sau yêu cầu rõ ràng.',
    schema: z.strictObject({ projectId: id, needItemId: id, quantity: z.int().min(1).max(10_000_000) }) },
  prepareHandover: { roles: ['user'], read: false,
    description: 'Chuẩn bị nháp báo đã bàn giao một khoản của người đang đăng nhập.',
    schema: z.strictObject({ contributionId: id, note: z.string().trim().max(500).optional() }) },
  getVerificationDossier: { roles: ['verifier'], read: true,
    description: 'Đọc hồ sơ đang chờ xác minh theo ngữ cảnh hồ sơ hiện tại.',
    schema: z.strictObject({}) },
  prepareReview: { roles: ['verifier'], read: false,
    description: 'Chuẩn bị nháp cho lựa chọn duyệt hoặc trả mà Verifier đã nêu rõ. Lấy quyết định từ thao tác của Verifier.',
    schema: z.strictObject({ projectId: id, expectedSubmissionNo: z.int().positive().nullable(), reason: z.string().trim().max(1000).optional() }) },
} satisfies Record<AgentTool, { roles: AgentRole[]; read: boolean; description: string; schema: z.ZodType }>

export type AgentToolDefinition = { type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }
export type AgentToolResult = {
  data: unknown; count?: number; message?: string; sources?: ChatSource[]; indexedSources?: IndexedChatSource[];
  draft?: AgentActionDraft
  choices?: { id: string; label: string }[]
  clarification?: string
  verify?: () => Promise<void>
}
export type AgentToolHandlers = {
  [K in AgentTool]?: (
    args: z.output<(typeof definitions)[K]['schema']>, input: AgentChatRequest & { runId?: string }, actor: UserRow | null, signal?: AbortSignal,
  ) => Promise<AgentToolResult>
}

function registered(name: string): name is AgentTool {
  return Object.hasOwn(definitions, name)
}

export function availableAgentTools(handlers: AgentToolHandlers, role: AgentRole): AgentToolDefinition[] {
  return Object.keys(handlers).filter(registered).flatMap(name => {
    const { roles, schema, description } = definitions[name]
    if (!handlers[name] || !(roles as AgentRole[]).includes(role)) return []
    return [{ type: 'function', function: { name, description, parameters: z.toJSONSchema(schema, { io: 'input' }) } }]
  })
}

export function resolveAgentTool(handlers: AgentToolHandlers, actor: UserRow | null, name: string, args: unknown) {
  if (!registered(name)) return null
  const { roles, schema, read } = definitions[name]
  const handler = handlers[name] as AgentToolHandlers[AgentTool] | undefined
  if (!handler || !(roles as AgentRole[]).includes(actor?.role ?? 'guest')) return { name, read }
  const parsed = schema.safeParse(args)
  if (!parsed.success) return { name, read }
  return {
    name, read,
    // Schema and handler are selected by the same discriminant.
    run: (input: AgentChatRequest & { runId?: string }, signal?: AbortSignal) => handler(parsed.data as never, input, actor, signal),
  }
}

export const agentTargetUnavailable = () => new HttpError(404, 'AGENT_TARGET_UNAVAILABLE', 'Không tìm thấy đối tượng có thể tra cứu.')

export async function agentGuardScope(
  db: Db,
  input: AgentChatRequest,
  actor: UserRow | null
): Promise<AgentGuardScope> {
  if (!actor) return { role: 'guest' }
  const context = input.context
  if (actor.role === 'user') {
    if (context?.kind === 'project') {
      const project = await projects.findProject(db, context.projectId)
      if (project && isPublicProject(project))
        return { role: 'user', screen: context.kind }
    }
    if (context?.kind === 'handover') {
      const contribution = await contributions.findContribution(
        db,
        context.contributionId
      )
      const project =
        contribution?.contributorId === actor.id
          ? await projects.findProject(db, contribution.projectId)
          : null
      if (project && isPublicProject(project))
        return { role: 'user', screen: context.kind }
    }
    return { role: 'user' }
  }
  if (actor.role === 'verifier') {
    if (context?.kind === 'verification') {
      const project = await projects.findProject(db, context.projectId)
      if (
        project &&
        canVerifyProject(project, actor).ok &&
        (await verification.findLatestSubmissionNo(db, project.id)) ===
          context.expectedSubmissionNo
      )
        return { role: 'verifier', screen: context.kind }
    }
    return { role: 'verifier' }
  }
  return { role: actor.role }
}

export function createReadTools(deps: { db: Db; chatDb: Db; embedder: ChatEmbedder; today: () => string }): AgentToolHandlers {
  return {
    async searchKnowledge({ query }, _input, _actor, signal) {
      const candidates = await retrieve(deps.chatDb, deps.embedder, query, undefined, undefined, signal)
      const { sources } = filterSafeChatSources(candidates)
      const selected = candidates.filter(item => sources.some(source => source.id === item.id))
      if (!await sourcesStillPublic(deps.chatDb, selected)) return { data: [], count: 0 }
      return { data: sources, sources, indexedSources: selected, count: sources.length }
    },
    async findProjects({ keyword: q, location, needKind }, _input, _actor, signal) {
      const area = location ? resolveSearchLocation(location) : null
      if (area?.kind === 'clarification') return { data: [], count: 0, clarification: area.message }
      const inArea = (item: ProjectSummary) => {
        if (!area) return true
        if (area.kind === 'ward') return item.address?.wardCode === area.wardCode
        if (item.address) return item.address.provinceCode === area.provinceCode
        const legacy = resolveLegacyAddress(item.location)
        return legacy.kind !== 'unknown' && legacy.provinceCode === area.provinceCode
      }
      const result: ProjectSummary[] = []
      let page = 1
      // Catalog caps the search page size. Apply the separate location filter before taking five.
      while (result.length < 5) {
        signal?.throwIfAborted()
        const results = await listProjects({ ...deps, projects }, {
          q, kind: needKind, page, pageSize: area ? PAGE_SIZE.max : 5,
        })
        result.push(...results.items.filter(inArea))
        if (page >= results.totalPages) break
        page += 1
      }
      const items = result.slice(0, 5).map(({ id: projectId, name, location, status, needs }) => ({
        projectId, name, location, status, needs: needs.map(({ id: needItemId, label, unit, kind }) => ({ needItemId, label, unit, kind })),
      }))
      return {
        data: items, count: items.length, message: items.length
          ? items.map(item => `${item.name} · ${item.location} · ${STATUS_LABEL[item.status]}`).join('\n') : 'Không tìm thấy dự án phù hợp.',
        choices: items.map(item => ({ id: item.projectId, label: item.name })),
        verify: () => confirmPublicProjects(deps.db, items.map(item => item.projectId)),
      }
    },
    async getProjectProgress({ projectId }, input) {
      if (input.context?.kind === 'project' && input.context.projectId !== projectId)
        throw new HttpError(409, 'AGENT_TARGET_CONFLICT', 'Bạn muốn xem dự án đang mở hay dự án vừa nhắc đến?')
      const detail = await projects.loadVisibleDetail(deps.db, projectId, null)
      if (!detail) throw agentTargetUnavailable()
      const needs = detail.needs.map(({ id: needItemId, label, unit, targetQty, confirmedQty, kind }) => ({ needItemId, label, unit, targetQty, confirmedQty, kind }))
      const readAt = new Date().toISOString()
      const progress = needs.map(item => `${item.label} · đã xác nhận ${item.confirmedQty}/${item.targetQty} ${item.unit}`)
      return { data: { projectId, name: detail.name, needs, readAt }, count: needs.length,
        message: [detail.name, ...(progress.length ? progress : ['Chưa có hạng mục công khai.'])].join('\n'),
        verify: () => confirmPublicProjects(deps.db, [projectId]),
      }
    },
    async getMyContributions({ projectId, status, from, to }, _input, actor) {
      if (actor?.role !== 'user') throw agentTargetUnavailable()
      const source = await deps.db.transaction(tx => dashboard.sourceFor(tx, actor), { isolationLevel: 'repeatable read' })
      const items = buildDashboard(actor, source, deps.today()).contributions.filter(item =>
        item.availability !== 'unavailable' && item.projectName && (!projectId || item.projectId === projectId) &&
        (!status || item.status === status) && (!from || item.createdAt.slice(0, 10) >= from) &&
        (!to || item.createdAt.slice(0, 10) <= to)).slice(0, 15).map(item => {
          const contribution = source.contributions.find(row => row.id === item.id)
          const project = source.projects.find(row => row.id === item.projectId)
          const need = source.needs.find(row => row.id === contribution?.needItemId)
          const canReportHandover = !!(project && contribution && need &&
            allowedTransitions(contribution, project, need.kind, actor).includes('delivered'))
          return { ...item, canReportHandover }
        })
      return { data: items, count: items.length, message: items.length
        ? items.map(item => `${item.projectName} · ${item.quantity} ${item.unit} (${item.needLabel}) · ${item.kind === 'money_declaration'
          ? MONEY_CONTRIBUTION_LABEL[item.status] : CONTRIBUTION_STATUS_LABEL[item.status]}`).join('\n')
        : 'Không tìm thấy khoản góp phù hợp.',
        verify: () => confirmPublicProjects(deps.db, [...new Set(items.map(item => item.projectId))]),
      }
    },
  }
}

async function confirmPublicProjects(db: Db, ids: string[]) {
  for (const id of ids) {
    const project = await projects.findProject(db, id)
    if (!project || !isPublicProject(project)) throw agentTargetUnavailable()
  }
}
