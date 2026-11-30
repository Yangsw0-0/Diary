import { afterEach, expect, it, vi } from 'vitest'
import { decodeSpark, validPropertyValue } from '@/domain/Spark'
import { SparkSession } from '@/application/SparkSession'
import type { SparkFile } from '@/domain/SparkRepository'
afterEach(() => vi.useRealTimers())
const legacy = {
  version: 1,
  notes: [
    {
      id: 'n',
      title: '原标题',
      body: '正文\n保持',
      createdAt: '2026-11-01',
      updatedAt: '2026-11-30',
      properties: [
        { id: 'p', name: '分类', value: '旧值' },
        { id: 'p2', name: '重要度', value: '★★★' },
      ],
    },
  ],
}
function fixture(initial: unknown = null) {
  let file: SparkFile | null = initial ? { json: JSON.stringify(initial), revision: 'r' } : null
  const repository = {
    read: vi.fn(async () => file),
    save: vi.fn(async (json: string) => {
      file = { json, revision: crypto.randomUUID() }
      return file
    }),
  }
  return { session: new SparkSession(repository), repository }
}
it('migrates v1 without writes or losing order, titles, body, IDs and values; roundtrips v2 with default slot', async () => {
  const { session, repository } = fixture(legacy)
  await session.ensureLoaded()
  const doc = session.getSnapshot().document,
    n = doc.notes[0]!
  expect(doc.version).toBe(2)
  expect(n.id).toBe('n')
  expect(n.title).toBe('原标题')
  expect(n.body).toBe('正文\n保持')
  expect(n.properties.map((p) => p.value)).toEqual(['旧值', '★★★'])
  expect(n.properties.map((p) => p.id)).toEqual(['p', 'p2'])
  expect(n.colorSlot).toBe(0)
  expect(repository.save).not.toHaveBeenCalled()
  expect(decodeSpark(doc)).toEqual(doc)
  session.edit('n', { colorSlot: 4 })
  expect(await session.flush()).toBe(true)
  expect(JSON.parse(repository.save.mock.calls[0]![0]).version).toBe(2)
  session.reset()
})
it('distinguishes note removal/default removal/archive, inherits structure without values, and survives restart', async () => {
  const { session: s, repository } = fixture()
  await s.ensureLoaded()
  const first = s.add()
  let n = s.getSnapshot().document.notes[0]!
  const list = s.define({ name: '计划', type: 'list', options: ['探索', '实践'] })
  s.attach(first, list)
  n = s.getSnapshot().document.notes[0]!
  s.edit(first, {
    properties: n.properties
      .filter((p) => p.name !== '重要度')
      .map((p) => (p.definitionId === list ? { ...p, value: '实践' } : p)),
  })
  const next = s.add(),
    nn = s.getSnapshot().document.notes.find((n) => n.id === next)!
  expect(nn.properties.map((p) => p.name)).toEqual(['日期', '分类', '计划'])
  expect(nn.properties.every((p) => p.value === '')).toBe(true)
  s.setDefault(list, false)
  expect(
    s
      .getSnapshot()
      .document.notes.find((n) => n.id === first)!
      .properties.find((p) => p.definitionId === list)!.value,
  ).toBe('实践')
  const existing = s.getSnapshot().document.notes.find((n) => n.id === first)!
  s.edit(first, {
    properties: existing.properties.map((p) =>
      p.definitionId === list ? { ...p, value: '探索' } : p,
    ),
  })
  expect(s.getSnapshot().document.defaultDefinitionIds).not.toContain(list)
  s.archiveDefinition(list)
  expect(
    s
      .getSnapshot()
      .document.notes.find((n) => n.id === first)!
      .properties.some((p) => p.definitionId === list),
  ).toBe(true)
  await s.flush()
  const other = new SparkSession(repository)
  await other.ensureLoaded()
  expect(other.getSnapshot().document).toEqual(s.getSnapshot().document)
  s.reset()
  other.reset()
})
it('renames by stable ID, preserves incompatible values across type changes and recovers as independent text', async () => {
  const { session: s } = fixture(legacy)
  await s.ensureLoaded()
  const p = s.getSnapshot().document.notes[0]!.properties[0]!
  s.updateDefinition(p.definitionId, { name: '日期类', type: 'date' })
  const after = s.getSnapshot().document.notes[0]!.properties[0]!
  expect(after.value).toBe('旧值')
  expect(after.name).toBe('日期类')
  expect(validPropertyValue(after)).toBe(false)
  s.preserveAsText('n', after)
  const restored = s.getSnapshot().document.notes[0]!.properties[0]!
  expect(restored.value).toBe('旧值')
  expect(restored.type).toBe('text')
  expect(restored.definitionId).not.toBe(p.definitionId)
  expect(() => s.define({ name: ' 日期类 ', type: 'text', options: [] })).toThrow('重复')
  expect(validPropertyValue({ type: 'date', options: [], value: '2026-02-30' })).toBe(false)
  expect(validPropertyValue({ type: 'date', options: [], value: '2024-02-29' })).toBe(true)
  expect(validPropertyValue({ type: 'color', options: ['#ffffff'], value: '#000000' })).toBe(false)
  s.reset()
})
it('restores a card when delete persistence fails and keeps other edits', async () => {
  const { session: s, repository } = fixture(legacy)
  await s.ensureLoaded()
  s.add()
  repository.save.mockRejectedValueOnce(Error('不可写'))
  expect(await s.removeAndSave('n')).toBe(false)
  expect(s.getSnapshot().document.notes.some((n) => n.id === 'n')).toBe(true)
  expect(s.getSnapshot().document.notes).toHaveLength(2)
  expect(s.getSnapshot().error).toContain('不可写')
  expect(s.getSnapshot().dirty).toBe(true)
  expect(await s.flush()).toBe(true)
  s.reset()
})
