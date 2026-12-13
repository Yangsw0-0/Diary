import { record, string, unique, validAnchor, type Anchor } from './Footprints'

export const messageKinds = {
  answer: 'AI 回答',
  question: '我的追问',
  note: '个人后记',
  other: '他人回应',
  quote: '引用',
  custom: '自定义来源',
} as const
export type MessageKind = keyof typeof messageKinds
export interface EchoMessage {
  id: string
  kind: MessageKind
  body: string
  createdAt: string
  source: string
  model: string
  avatar?: string
  recipient?: string
  sentContent?: string
  requestId?: string
  variantOf?: string
  selected?: boolean
  state?: 'running' | 'stopped' | 'error' | 'complete'
}
export interface EchoThread {
  id: string
  name: string
  anchor: Anchor | null
  roleId: string
  messages: EchoMessage[]
}
export interface EchoDocument {
  version: 1
  diaryId: string
  threads: EchoThread[]
  drafts?: Record<string, string>
}

export function emptyEcho(diaryId: string | null): EchoDocument {
  return { version: 1, diaryId: diaryId ?? crypto.randomUUID(), threads: [] }
}
export function echoMessage(kind: MessageKind, body: string, source = ''): EchoMessage {
  return {
    id: crypto.randomUUID(),
    kind,
    body,
    source,
    model: '',
    createdAt: new Date().toISOString(),
  }
}
const message = (v: unknown) =>
  record(v) &&
  Object.hasOwn(messageKinds, String(v.kind)) &&
  [v.body, v.createdAt, v.source, v.model].every(string) &&
  [v.avatar, v.requestId, v.variantOf, v.recipient, v.sentContent].every(
    (k) => k === undefined || string(k),
  ) &&
  (v.selected === undefined || typeof v.selected === 'boolean') &&
  (v.state === undefined || ['running', 'stopped', 'error', 'complete'].includes(String(v.state)))
export function decodeEcho(json: unknown): EchoDocument {
  if (
    !record(json) ||
    json.version !== 1 ||
    !string(json.diaryId) ||
    (json.drafts !== undefined &&
      (!record(json.drafts) || Object.values(json.drafts).some((v) => !string(v)))) ||
    !unique(
      json.threads,
      (t) =>
        record(t) &&
        string(t.name) &&
        string(t.roleId) &&
        (t.anchor === null || validAnchor(t.anchor)) &&
        unique(t.messages, message),
    )
  )
    throw new Error('回响数据损坏或版本未知，磁盘内容已保留')
  return json as unknown as EchoDocument
}
