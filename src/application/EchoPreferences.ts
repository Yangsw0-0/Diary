import { useSyncExternalStore } from 'react'
import { record, string } from '@/domain/Footprints'

export interface AIService {
  id: string
  name: string
  base: string
  protocol: 'responses' | 'chat'
  model: string
  stream: boolean
}
export interface EchoRole {
  id: string
  name: string
  avatar: string
  instructions: string
  service: string
  model: string
  history: string
  archived: boolean
}
export interface EchoPreferences {
  services: AIService[]
  roles: EchoRole[]
  defaultRole: string
  bubbles: boolean
  width: number
}
const KEY = 'diary.echo.preferences.v1'
const defaults: EchoPreferences = {
  services: [],
  roles: [],
  defaultRole: '',
  bubbles: true,
  width: 380,
}
export function newService(preset: 'openai' | 'deepseek' | 'custom'): AIService {
  const config = {
    openai: { name: 'OpenAI', base: 'https://api.openai.com/v1', protocol: 'responses' as const },
    deepseek: { name: 'DeepSeek', base: 'https://api.deepseek.com', protocol: 'chat' as const },
    custom: { name: '兼容服务', base: '', protocol: 'chat' as const },
  }
  return { ...config[preset], id: crypto.randomUUID(), model: '', stream: true }
}
export const newRole = (): EchoRole => ({
  id: crypto.randomUUID(),
  name: '',
  avatar: '',
  instructions: '',
  service: '',
  model: '',
  history: '3',
  archived: false,
})

let current: EchoPreferences | null = null
const listeners = new Set<() => void>()
function get(): EchoPreferences {
  if (current) return current
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (record(value)) {
      const services = Array.isArray(value.services)
        ? (value.services.filter(
            (v: unknown) =>
              record(v) &&
              [v.id, v.name, v.base, v.model].every(string) &&
              ['responses', 'chat'].includes(String(v.protocol)) &&
              typeof v.stream === 'boolean',
          ) as AIService[])
        : []
      const roles = Array.isArray(value.roles)
        ? (value.roles.filter(
            (v: unknown) =>
              record(v) &&
              [v.id, v.name, v.avatar, v.instructions, v.service, v.model, v.history].every(
                string,
              ) &&
              typeof v.archived === 'boolean',
          ) as EchoRole[])
        : []
      return (current = {
        services,
        roles,
        defaultRole: string(value.defaultRole) ? value.defaultRole : '',
        bubbles: value.bubbles !== false,
        width: typeof value.width === 'number' ? Math.min(640, Math.max(300, value.width)) : 380,
      })
    }
  } catch {
    /* use defaults on unavailable preference storage */
  }
  return (current = defaults)
}
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function useEchoPreferences() {
  return useSyncExternalStore(subscribe, get)
}
export function updateEchoPreferences(update: (value: EchoPreferences) => EchoPreferences) {
  const next = update(get())
  localStorage.setItem(KEY, JSON.stringify(next))
  current = next
  for (const listener of listeners) listener()
}
export const updateEntry = <T extends { id: string }>(values: T[], next: T) =>
  values.some((item) => item.id === next.id)
    ? values.map((item) => (item.id === next.id ? next : item))
    : [...values, next]
