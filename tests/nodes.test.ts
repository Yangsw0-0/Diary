import { afterEach, expect, it, vi } from 'vitest'
import { decodeNodes, emptyNodes, flattenNodes } from '@/domain/NodesDocument'
import { NodesSession } from '@/application/NodesSession'
import { NodePalette } from '@/application/NodePalette'
import { gapPx, labelLayout, nearestNodeIndex, timelinePositions } from '@/application/nodeTimeline'
import { wheelPosition, snapWheel, wheelWindow } from '@/application/nodeWheel'
import type { NodeRepository, NodesFile } from '@/domain/NodeRepository'
const event = {
  id: 'event',
  title: '事件',
  colorIndex: 0,
  createdAt: '2026-11-20T00:00:00Z',
  updatedAt: '2026-11-20T00:00:00Z',
}
const doc = { version: 2, nodes: [{ id: 'node', date: '2024-02-29', events: [event] }] }
afterEach(() => vi.useRealTimers())
it('validates grouped events, duplicate IDs, dates, missing fields and unknown versions', () => {
  expect(decodeNodes(doc).nodes[0]?.events).toHaveLength(1)
  for (const bad of [
    { ...doc, version: 9 },
    { version: 2, nodes: [...doc.nodes, ...doc.nodes] },
    { version: 2, nodes: [{ ...doc.nodes[0], date: '2023-02-29' }] },
    { version: 2, nodes: [{ ...doc.nodes[0], events: [event, event] }] },
    { version: 2, nodes: [{ ...doc.nodes[0], events: [{ ...event, title: ' ' }] }] },
  ])
    expect(() => decodeNodes(bad)).toThrow()
  const legacy = decodeNodes({ version: 1, nodes: [{ ...event, id: 'old', date: '2024-02-29' }] })
  expect(legacy.version).toBe(2)
  expect(legacy.nodes[0]?.events[0]?.title).toBe('事件')
})
function repository() {
  let file: NodesFile | null = null
  const repo: NodeRepository = {
    read: vi.fn(async () => file),
    save: vi.fn(async (json) => {
      file = { json, revision: crypto.randomUUID() }
      return file
    }),
    backup: vi.fn(async () => null),
  }
  return repo
}
it('groups same-day events and moves only the edited event to another date', async () => {
  const repo = repository(),
    session = new NodesSession(repo)
  await session.ensureLoaded()
  session.edit('2024-02-29', '一', 0)
  const first = flattenNodes(session.getSnapshot().document)[0]!
  session.edit('2024-02-29', '二', 1)
  expect(session.getSnapshot().document.nodes).toHaveLength(1)
  session.edit('2025-01-01', '一修改', 2, first.id)
  expect(session.getSnapshot().document.nodes).toHaveLength(2)
  session.remove(first.id)
  expect(session.getSnapshot().document.nodes).toHaveLength(1)
  expect(await session.flush()).toBe(true)
  expect(JSON.parse((vi.mocked(repo.save).mock.calls[0] ?? [])[0] ?? '{}').version).toBe(2)
})
it('debounces saves, serializes edits during save, and retains failed drafts', async () => {
  vi.useFakeTimers()
  const repo = repository(),
    session = new NodesSession(repo)
  await session.ensureLoaded()
  let resolve!: (file: NodesFile) => void
  vi.mocked(repo.save).mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r
      }),
  )
  session.edit('2026-01-01', '初始', 0)
  await vi.advanceTimersByTimeAsync(799)
  expect(repo.save).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  session.edit('2026-01-02', '新增', 1)
  resolve({ json: JSON.stringify(emptyNodes()), revision: 'r1' })
  await session.flush()
  expect(repo.save).toHaveBeenCalledTimes(2)
  expect(session.getSnapshot().dirty).toBe(false)
  vi.mocked(repo.save).mockRejectedValueOnce(new Error('conflict'))
  session.edit('2026-01-03', '不能丢', 2)
  expect(await session.flush()).toBe(false)
  expect(session.getSnapshot().dirty).toBe(true)
  expect(flattenNodes(session.getSnapshot().document)).toHaveLength(3)
  session.reset()
})
it('blocks corrupt documents and preserves drafts on external change', async () => {
  const repo = repository()
  vi.mocked(repo.read).mockResolvedValueOnce({ json: 'broken', revision: 'r1' })
  const session = new NodesSession(repo)
  await session.ensureLoaded()
  expect(session.getSnapshot().blocked).toBe(true)
  expect(() => session.edit('2026-01-01', '不能覆盖', 0)).toThrow()
  expect(repo.save).not.toHaveBeenCalled()
  await session.backupAndReset()
  expect(repo.backup).toHaveBeenCalledTimes(1)
  session.edit('2026-01-01', '草稿', 0)
  vi.mocked(repo.read).mockResolvedValueOnce({ json: '{}', revision: 'external' })
  await session.checkExternalChange()
  expect(session.getSnapshot().error).toMatch(/外部/)
  expect(session.getSnapshot().dirty).toBe(true)
  session.reset()
})
it('keeps timeline gaps strictly increasing even for long spans and windows wheel items', () => {
  const spans = [1, 180, 365, 3650, 7300, 3000000].map(gapPx)
  expect(spans.every((v, i) => !i || v > spans[i - 1]!)).toBe(true)
  const positions = timelinePositions(['2020-01-01', '2021-01-01', '2023-01-01'], 1000)
  expect(positions[0]).toBe(500)
  expect(positions[2]).toBeCloseTo(500 + gapPx(366) + gapPx(730))
  expect(timelinePositions(['2020-01-01'], 1000)).toEqual([500])
  const labels = labelLayout(positions)
  expect(labels.map((pair) => pair.date.side)).toEqual([-1, 1, -1])
  expect(labels.every((pair) => pair.date.width === 76 && pair.event.width === 216)).toBe(true)
  expect(labels.every((pair) => pair.date.offset >= 14 && pair.event.offset >= 40)).toBe(true)
  expect(nearestNodeIndex(600, positions, 400)).toBe(1)
  expect(nearestNodeIndex(0, positions, 400)).toBe(0)
  expect(wheelPosition(2, 50, 360, 10)).toBeLessThan(2)
  expect(wheelPosition(0, 10000, 360, 10)).toBe(-0.35)
  expect(snapWheel(15, 4)).toBe(3)
  expect(wheelWindow(500, 1000)).toHaveLength(9)
  expect(wheelWindow(0, 10)).toEqual([0, 1, 2, 3, 4])
  expect(wheelWindow(9.6, 10)).toEqual([5, 6, 7, 8, 9])
})
it('publishes focus changes only for a different event', async () => {
  const repo = repository(),
    session = new NodesSession(repo)
  await session.ensureLoaded()
  session.edit('2026-01-01', '一', 0)
  session.edit('2026-01-01', '二', 1)
  await session.flush()
  const [first, second] = flattenNodes(session.getSnapshot().document)
  const listener = vi.fn()
  session.subscribe(listener)
  session.focus(first!.id)
  expect(listener).toHaveBeenCalledTimes(1)
  listener.mockClear()
  session.focus(first!.id)
  expect(listener).not.toHaveBeenCalled()
  session.focus(second!.id)
  expect(listener).toHaveBeenCalledTimes(1)
  session.reset()
})
it('clears the saving flag on reset even while a save is pending', async () => {
  const repo = repository(),
    session = new NodesSession(repo)
  await session.ensureLoaded()
  let reject!: (error: Error) => void
  vi.mocked(repo.save).mockImplementationOnce(
    () =>
      new Promise((_, fail) => {
        reject = fail
      }),
  )
  session.edit('2026-01-01', '草稿', 0)
  const saving = session.flush()
  expect(session.getSnapshot().saving).toBe(true)
  session.reset()
  expect(session.getSnapshot().saving).toBe(false)
  reject(new Error('aborted'))
  await saving
  expect(session.getSnapshot().saving).toBe(false)
  session.reset()
})
it('persists a validated six-slot palette and restores defaults', () => {
  localStorage.clear()
  const palette = new NodePalette(localStorage)
  palette.setColor(1, '#ffffff')
  expect(new NodePalette(localStorage).getSnapshot()[1]).toBe('#ffffff')
  expect(() => palette.setColor(6, '#ffffff')).toThrow()
  palette.reset()
  expect(palette.getSnapshot()[1]).not.toBe('#ffffff')
})

it('keeps extreme palette colors readable', async () => {
  const { readableInk } = await import('@/application/NodePalette')
  expect(readableInk('#ffffff', '#ffffff')).toBe('#000000')
  expect(readableInk('#000000', '#000000')).toBe('#ffffff')
  expect(readableInk('#ffff00', '#ffffff')).toBe('#000000')
})

it('ignores an old workspace read and loads the new workspace after reset', async () => {
  const repo = repository()
  let resolve!: (file: NodesFile | null) => void
  vi.mocked(repo.read).mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r
      }),
  )
  const session = new NodesSession(repo)
  const old = session.ensureLoaded()
  session.reset()
  const next = session.ensureLoaded()
  resolve({ json: JSON.stringify(doc), revision: 'old' })
  await Promise.all([old, next])
  expect(session.getSnapshot().document.nodes).toHaveLength(0)
  expect(repo.read).toHaveBeenCalledTimes(2)
})

it('keeps labels inside the 120px minimum timeline and separates dense neighboring dates', () => {
  // Original second event lane: axis 60 + point half 12 - offset 78 - label 34 = -40px.
  expect(60 + 12 - 78 - 34).toBe(-40)
  for (const height of [120, 176, 300]) {
    const positions = timelinePositions(
      ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01'],
      500,
      128,
    )
    const labels = labelLayout(positions, 76, 216, height)
    labels.forEach((pair) => {
      for (const [type, label] of Object.entries(pair)) {
        const h = type === 'event' ? 34 : 14
        const top =
          label.side === -1 ? height / 2 + 12 - label.offset - h : height / 2 - 12 + label.offset
        expect(top).toBeGreaterThanOrEqual(6)
        expect(top + h).toBeLessThanOrEqual(height - 6)
      }
    })
    expect(positions[2]! - positions[0]!).toBeGreaterThan(216)
  }
})
