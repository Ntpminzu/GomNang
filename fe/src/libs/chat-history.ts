import type { ChatTurn, ChatReply, ChatSource } from '@gomnang/domain/types.ts'
export type ChatUiTurn = ChatTurn & {
  eventId?: string
  status?: ChatReply['status']
  reasonCode?: string
  sources?: ChatSource[]
  modelName?: string
}
export function buildChatHistory(messages: ChatUiTurn[]): ChatTurn[] {
  const history: ChatTurn[] = []
  for (let i = 1; i < messages.length; i++) {
    const answer = messages[i],
      question = messages[i - 1]
    if (answer.role !== 'assistant' || question.role !== 'user' || !answer.status)
      continue
    if (answer.reasonCode === 'SECRET_INPUT') {
      history.length = 0
      continue
    }
    history.push(
      { role: 'user', content: question.content },
      { role: 'assistant', content: answer.content }
    )
  }
  return history.slice(-8)
}
