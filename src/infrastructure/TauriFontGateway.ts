import { invoke } from '@tauri-apps/api/core'
import type { FontGateway, LocalFont } from '@/application/FontLibrary'
async function fontCommand<T>(
  name: string,
  args?: Parameters<typeof invoke>[1],
  options?: Parameters<typeof invoke>[2],
): Promise<T> {
  try {
    return await invoke<T>(name, args, options)
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : error && typeof error === 'object' && 'message' in error
          ? String(error.message)
          : '字体文件操作失败'
    throw new Error(message, { cause: error })
  }
}
function entry(value: unknown): LocalFont {
  if (!value || typeof value !== 'object') throw Error('字体返回数据无效')
  const v = value as Record<string, unknown>
  if (
    typeof v.id !== 'string' ||
    !/^[\da-f]{64}-[\da-f]+\.(ttf|otf|woff2?)$/i.test(v.id) ||
    typeof v.name !== 'string' ||
    typeof v.size !== 'number'
  )
    throw Error('字体返回数据无效')
  return { id: v.id, name: v.name, size: v.size }
}
export class TauriFontGateway implements FontGateway {
  async list(root?: string) {
    const values: unknown = await fontCommand('list_fonts', { expectedRoot: root ?? null })
    if (!Array.isArray(values)) throw Error('字体列表无效')
    return values.map(entry)
  }
  async read(id: string, root?: string) {
    const value: unknown = await fontCommand('read_font', { id, expectedRoot: root ?? null })
    if (!(value instanceof ArrayBuffer)) throw Error('字体内容无效')
    return value
  }
  async import(name: string, bytes: Uint8Array, root?: string) {
    const encoded = Array.from(new TextEncoder().encode(name), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')
    return entry(
      await fontCommand('import_font', bytes, {
        headers: {
          'x-diary-font-name': encoded,
          'x-diary-font-root': Array.from(new TextEncoder().encode(root ?? ''), (b) =>
            b.toString(16).padStart(2, '0'),
          ).join(''),
        },
      }),
    )
  }
  async remove(id: string, root?: string) {
    await fontCommand('remove_font', { id, expectedRoot: root ?? null })
  }
}
