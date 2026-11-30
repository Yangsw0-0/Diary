import { invoke } from '@tauri-apps/api/core'
import type { SparkFile, SparkRepository } from '@/domain/SparkRepository'
function decode(value: unknown): SparkFile {
  if (
    !value ||
    typeof value !== 'object' ||
    !('json' in value) ||
    typeof value.json !== 'string' ||
    !('revision' in value) ||
    typeof value.revision !== 'string'
  )
    throw new Error('灵感存储响应无效')
  return { json: value.json, revision: value.revision }
}
export class TauriSparkRepository implements SparkRepository {
  async read(): Promise<SparkFile | null> {
    const value: unknown = await invoke('read_sparks')
    return value === null ? null : decode(value)
  }
  async save(json: string, expectedRevision: string | null, force: boolean): Promise<SparkFile> {
    return decode(await invoke('save_sparks', { json, expectedRevision, force }))
  }
}
