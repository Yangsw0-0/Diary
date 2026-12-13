import { Channel, invoke } from '@tauri-apps/api/core'
import type { RequestSnapshot } from '@/application/EchoRequest'

export const credentialState = (id: string, base: string) =>
  invoke<boolean>('credential_status', { id, base })
export const changeCredential = (id: string, base: string, secret: string | null) =>
  invoke<void>('change_credential', { id, base, secret })
export const listModels = (id: string, base: string) =>
  invoke<string[]>('list_echo_models', { id, base })
export const cancelNetwork = (requestId: string) => invoke<void>('cancel_network', { requestId })
export function sendEcho(
  root: string,
  requestId: string,
  input: RequestSnapshot,
  onText: (text: string) => void,
) {
  const channel = new Channel<{ text: string }>()
  channel.onmessage = (delta) => onText(delta.text)
  return invoke<void>('send_echo', { root, requestId, input, channel })
}
