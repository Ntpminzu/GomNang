import type { OllamaAgent } from '../../be/src/modules/chat/chat.model.ts'
import type { AgentActionDraft, AgentChatRequest } from '@gomnang/domain/agent.ts'
import { DEMO_IDS } from '@gomnang/domain/demo-data.ts'
import { HttpError } from '../../be/src/common/errors/http-error.ts'

export const fixtureAgentModel: OllamaAgent = {
  async next(messages, tools, signal) {
    const call = (name: string, args: Record<string, unknown>) => ({
      role: 'assistant' as const, content: '', tool_calls: [{ function: { name, arguments: args } }],
    })
    const current = messages.at(-1)!
    const projectId = DEMO_IDS.projects.hoaMai
    if (current.role === 'tool') {
      if (current.tool_name === 'searchKnowledge') return { role: 'assistant', content: 'Bạn cần đăng nhập để tạo dự án [1].' }
      const userTurn = [...messages].reverse().find(item => item.role === 'user')
      if (current.tool_name === 'findProjects' && userTurn && userTurn.content.includes('Tôi muốn góp ở TP.HCM')) {
        return call('prepareContribution', { projectId, needItemId: DEMO_IDS.needs.com, quantity: 5 })
      }
      return { role: 'assistant', content: '' }
    }
    const input = JSON.parse(current.content) as AgentChatRequest & { selectedDraft?: AgentActionDraft }
    const historyText = messages.filter(item => item.role === 'user' && item !== current).map(item => item.content).join('\n')
    if (input.message === '__e2e_cancel_agent__') {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 2_000)
        signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason) }, { once: true })
      })
    }
    if (input.message === '__e2e_agent_offline__') throw new HttpError(503, 'CHAT_MODEL_UNAVAILABLE', 'Model Agent không khả dụng.')
    if (input.selectedDraft?.type === 'create_contribution') {
      if (input.message.includes('sữa')) {
        return call('prepareContribution', { projectId: input.selectedDraft.target.projectId, needItemId: DEMO_IDS.needs.sua, quantity: 6 })
      }
      const match = input.message.match(/(\d+)/)
      if (match) {
        return call('prepareContribution', {
          projectId: input.selectedDraft.target.projectId,
          needItemId: input.selectedDraft.target.needItemId,
          quantity: Number(match[1]),
        })
      }
    }
    if (input.message === 'Đổi thành 8 phần') {
      return call('prepareContribution', { projectId, needItemId: DEMO_IDS.needs.com, quantity: 8 })
    }
    if (input.message === 'Tôi muốn góp ở TP.HCM') {
      return call('findProjects', { location: 'TP.HCM' })
    }
    if (input.message === 'Tôi muốn góp, cần thêm thông tin') return { role: 'assistant', content: '' }
    if (input.message === 'Hoa Mai' || (input.context?.kind === 'project' && historyText.includes('Tôi muốn góp'))) {
      if (input.context?.kind === 'project' || historyText.includes('Tôi muốn góp')) {
        return call('prepareContribution', {
          projectId: input.context?.kind === 'project' ? input.context.projectId : projectId,
          needItemId: DEMO_IDS.needs.com,
          quantity: 5,
        })
      }
      return { role: 'assistant', content: '' }
    }
    if (input.context?.kind === 'handover') {
      return call('prepareHandover', { contributionId: input.context.contributionId, note: 'Đã bàn giao tại điểm hẹn' })
    }
    if (input.context?.kind === 'verification') {
      const { projectId, expectedSubmissionNo } = input.context
      if (input.context.decision) return call('prepareReview', { projectId, expectedSubmissionNo, reason: 'Cần bổ sung kế hoạch bàn giao vật phẩm.' })
      return call('getVerificationDossier', {})
    }
    if (input.message.startsWith('Nhận góp')) return call('prepareContribution', { projectId, needItemId: DEMO_IDS.needs.com, quantity: 5 })
    if (input.message.startsWith('Tiến độ')) return call('getProjectProgress', { projectId })
    if (input.message.startsWith('Khoản góp')) return call('getMyContributions', {})
    if (input.message.startsWith('Tìm dự án') && tools.some(tool => tool.function.name === 'findProjects')) {
      const search = /^Tìm dự án(?: (Hoa Mai))? ở (HCM|Hồ Chí Minh|TP\.HCM|quận Gò Vấp cũ)$/u.exec(input.message)
      if (search) {
        const [, keyword, location] = search
        return call('findProjects', keyword ? { keyword, location } : { location })
      }
      return call('findProjects', { keyword: 'Hoa Mai' })
    }
    return call('searchKnowledge', { query: 'tạo dự án' })
  },
}
