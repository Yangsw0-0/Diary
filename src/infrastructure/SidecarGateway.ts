import { invoke, isTauri } from '@tauri-apps/api/core'

export interface SidecarFile {
  json: string
  revision: string
}
export interface SidecarRead {
  file: SidecarFile | null
  diaryId: string | null
}
export interface SidecarWrite {
  root: string
  date: string | null
  json: string
  expectedRevision: string | null
  diaryRevision: string | null
  rebind: boolean
}
export interface SidecarGateway {
  read(root: string, date: string | null): Promise<SidecarRead>
  save(input: SidecarWrite): Promise<SidecarFile>
}

export function appMessage(reason: unknown): string {
  if (
    reason &&
    typeof reason === 'object' &&
    'message' in reason &&
    typeof reason.message === 'string'
  )
    return reason.message
  return '操作失败，请重试'
}

export const nativeSidecars: SidecarGateway = {
  read: (root, date) =>
    isTauri()
      ? invoke('read_sidecar', { root, date })
      : Promise.resolve({ file: null, diaryId: null }),
  save: (input) => invoke('save_sidecar', { input }),
}
