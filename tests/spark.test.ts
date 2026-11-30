import { afterEach, expect, it, vi } from 'vitest'
import { SparkSession } from '@/application/SparkSession'
import { decodeSpark } from '@/domain/Spark'
import type { SparkFile } from '@/domain/SparkRepository'
afterEach(() => vi.useRealTimers())
function repository() {
  let file: SparkFile | null = null
  return {
    read: vi.fn(async () => file),
    save: vi.fn(async (json: string, expected: string | null, force: boolean) => {
      if (!force && expected !== (file?.revision ?? null)) throw Error('外部修改')
      file = { json, revision: crypto.randomUUID() }
      return file
    }),
    external: (json: string) => {
      file = { json, revision: crypto.randomUUID() }
    },
  }
}
it('persists add/edit/property removal/deletion and restores after restart without copying tags', async () => {
  vi.useFakeTimers()
  const repo = repository(),
    s = new SparkSession(repo)
  await s.ensureLoaded()
  expect(repo.save).not.toHaveBeenCalled()
  const id = s.add(),
    note = s.getSnapshot().document.notes[0]!
  expect(note.properties.map((p) => p.name)).toEqual(['日期', '分类', '重要度'])
  const definitionId = s.define({ name: '关键词', type: 'text', options: [] })
  s.edit(id, {
    title: '很长的想法标题',
    body: '正文\n'.repeat(1000),
    properties: [
      ...note.properties.filter((p) => p.name !== '重要度'),
      { id: 'custom', definitionId, name: '关键词', type: 'text', options: [], value: '成长' },
    ],
  })
  await vi.advanceTimersByTimeAsync(800)
  expect(repo.save).toHaveBeenCalledTimes(1)
  const reopened = new SparkSession(repo)
  await reopened.ensureLoaded()
  expect(reopened.getSnapshot().document).toEqual(s.getSnapshot().document)
  expect(() =>
    s.edit(id, {
      properties: [
        { ...note.properties[0]!, id: 'x', name: 'A', value: '' },
        { ...note.properties[1]!, id: 'y', name: ' a ', value: '重复' },
      ],
    }),
  ).toThrow('重复')
  expect(s.getSnapshot().document.notes[0]?.body).toContain('正文')
  s.remove(id)
  await s.flush()
  await reopened.reload()
  expect(reopened.getSnapshot().document.notes).toHaveLength(0)
  s.reset()
  reopened.reset()
})
it('serializes in-flight edits, preserves a failure draft and supports explicit conflict recovery', async () => {
  const repo = repository(),
    s = new SparkSession(repo)
  await s.ensureLoaded()
  const id = s.add()
  await s.flush()
  s.edit(id, { title: '草稿' })
  repo.external(JSON.stringify({ version: 1, notes: [] }))
  expect(await s.flush()).toBe(false)
  expect(s.getSnapshot().dirty).toBe(true)
  expect(s.getSnapshot().document.notes[0]?.title).toBe('草稿')
  expect(await s.flush(true)).toBe(true)
  expect(s.getSnapshot().dirty).toBe(false)
  let release!: () => void
  repo.save.mockImplementationOnce(
    (json) =>
      new Promise((resolve) => {
        release = () => {
          repo.external(json)
          void repo.read().then((file) => resolve(file!))
        }
      }),
  )
  s.edit(id, { body: '初稿' })
  const pending = s.flush()
  await Promise.resolve()
  await Promise.resolve()
  s.edit(id, { body: '保存中继续写' })
  release()
  expect(await pending).toBe(true)
  expect(JSON.parse(repo.save.mock.calls.at(-1)![0]).notes[0].body).toBe('保存中继续写')
  s.reset()
})
it('blocks corrupt/unknown files and ignores results from an old workspace', async () => {
  for (const json of ['{bad', '{"version":9,"notes":[]}', '{"version":1,"notes":[{}]}']) {
    const s = new SparkSession({
      read: async () => ({ json, revision: 'r' }),
      save: async () => {
        throw Error('must not write')
      },
    })
    await s.ensureLoaded()
    expect(s.getSnapshot().blocked).toBe(true)
    expect(() => s.add()).toThrow()
    s.reset()
  }
  let finish!: (file: SparkFile | null) => void
  const repo = repository()
  repo.read.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const s = new SparkSession(repo),
    old = s.reload()
  await Promise.resolve()
  s.reset()
  await s.ensureLoaded()
  s.add()
  finish({ json: '{"version":1,"notes":[]}', revision: 'old' })
  await old
  expect(s.getSnapshot().document.notes).toHaveLength(1)
  s.reset()
  expect(() => decodeSpark({ version: 1, notes: [] })).not.toThrow()
})

it('does not save or allow a successful flush during IME composition', async () => {
  vi.useFakeTimers()
  const repo = repository(),
    s = new SparkSession(repo)
  await s.ensureLoaded()
  const id = s.add()
  await s.flush()
  repo.save.mockClear()
  s.setComposing(true)
  s.edit(id, { body: '输入中的文字' })
  await vi.advanceTimersByTimeAsync(1000)
  expect(repo.save).not.toHaveBeenCalled()
  expect(await s.flush()).toBe(false)
  s.setComposing(false)
  s.edit(id, { body: '完成选词' })
  await vi.advanceTimersByTimeAsync(800)
  expect(repo.save).toHaveBeenCalledTimes(1)
  expect(s.getSnapshot().dirty).toBe(false)
  s.reset()
})
