import type { EchoMessage } from '@/domain/Echo'
import type { Anchor } from '@/domain/Footprints'
import type { AIService, EchoRole } from './EchoPreferences'

export type ShareScope = 'none' | 'excerpt' | 'whole'
interface Prompt {
  role: 'system' | 'user' | 'assistant'
  content: string
}
export interface RequestSnapshot {
  id: string
  base: string
  protocol: AIService['protocol']
  model: string
  stream: boolean
  messages: Prompt[]
}

export function buildEchoRequest(
  service: AIService,
  role: EchoRole,
  history: EchoMessage[],
  historyScope: string,
  scope: ShareScope,
  anchor: Anchor | null,
  diary: string,
  question: string,
): RequestSnapshot {
  const messages: Prompt[] = []
  if (role.instructions.trim()) messages.push({ role: 'system', content: role.instructions })
  const eligible = history.filter(
    (m) => m.body.trim() && m.selected !== false && m.state !== 'running',
  )
  let start = 0
  if (historyScope !== 'all') {
    const count = Math.max(0, Math.min(20, Number(historyScope) || 0))
    start = eligible.length
    if (count) {
      let turns = 0
      while (start > 0 && turns < count) {
        start--
        if (eligible[start]?.kind === 'question') turns++
      }
    }
  }
  for (const message of eligible.slice(start))
    messages.push({
      role: message.kind === 'answer' ? 'assistant' : 'user',
      content:
        message.kind === 'answer' || message.kind === 'question'
          ? (message.sentContent ?? message.body)
          : `[${message.source || message.kind}]\n${message.body}`,
    })
  const content = scope === 'whole' ? diary : scope === 'excerpt' ? (anchor?.quote ?? '') : ''
  messages.push({
    role: 'user',
    content: content ? `日记引用\n${content}\n\n问题\n${question}` : question,
  })
  return {
    id: service.id,
    base: service.base,
    protocol: service.protocol,
    model: role.model.trim() || service.model.trim(),
    stream: service.stream,
    messages,
  }
}
