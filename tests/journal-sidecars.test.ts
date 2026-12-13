import { expect, it } from 'vitest'
import { captureAnchor, locateAnchor } from '@/application/EchoAnchor'
import { buildEchoRequest } from '@/application/EchoRequest'
import { newRole, newService } from '@/application/EchoPreferences'
import { footprintStatistics } from '@/application/FootprintStatistics'
import {
  decodeFootprints,
  emptyFootprints,
  newExperience,
  newFootprint,
  resolveFields,
  validExperienceDate,
} from '@/domain/Footprints'
import { echoMessage, emptyEcho, decodeEcho } from '@/domain/Echo'
import { SidecarSession } from '@/application/SidecarSession'
import type { SidecarFile, SidecarGateway } from '@/infrastructure/SidecarGateway'

const at = (date: string) => ({ ...newExperience(), date })
it('counts repeated visits and unique objects on occurrence dates', () => {
  const film = {
    ...newFootprint('长路', 'movie'),
    experiences: [at('2024-07-16'), at('2026-08'), at('2026-10-09')],
  }
  const unknown = { ...newFootprint('无日期影片', 'movie'), experiences: [at('')] }
  const planned = newFootprint('计划阅读', 'book')
  const all = footprintStatistics([film, unknown, planned])
  const thisYear = footprintStatistics([film, unknown, planned], '2026')
  expect([all.objects.length, all.visits.length, all.unknown.length]).toEqual([2, 4, 1])
  expect([
    thisYear.objects.length,
    thisYear.visits.length,
    thisYear.firstObjects.length,
    thisYear.revisits.length,
  ]).toEqual([1, 2, 0, 2])
  expect(thisYear.months.get('08')?.length).toBe(1)
  const percision = { ...film, experiences: [at('2026'), at('2026-10-09'), at('')] }
  const ambiguous = footprintStatistics([percision], '2026')
  expect([
    ambiguous.firstObjects.length,
    ambiguous.firstVisits.length,
    ambiguous.revisits.length,
  ]).toEqual([1, 0, 0])
  expect(ambiguous.months.get('月份未知')?.length).toBe(1)
})
it('validates leap days and keeps old field choices after template changes', () => {
  expect(['2024-02-29', '2000-02-29', '2026', '2026-12', ''].every(validExperienceDate)).toBe(true)
  expect(
    ['1900-02-29', '2026-02-29', '2026-00', '0000', '2026-04-31'].some(validExperienceDate),
  ).toBe(false)
  const doc = emptyFootprints()
  const category = doc.categories[0]!
  const field = {
    id: 'edition',
    name: '版本',
    type: '单选' as const,
    options: ['导演版'],
    archived: false,
  }
  const item = { ...newFootprint('同一影片', 'movie'), fields: [{ field, value: '导演版' }] }
  category.fields = [{ ...field, type: '数值' }]
  expect(resolveFields(item, category)[0]?.value).toBe('导演版')
  doc.items.push(item)
  expect(decodeFootprints(JSON.parse(JSON.stringify(doc))).items[0]?.fields[0]?.field.type).toBe(
    '单选',
  )
  expect(() => decodeFootprints({ ...doc, version: 2 })).toThrow()
})
const project = (text: string) => ({
  text,
  positions: Array.from({ length: text.length }, (_, index) => index + 1),
})
it('locates multiline exact quotes and rejects ambiguous duplicate occurrences', () => {
  const text = '背景：春天散步的时候记下。\n重复片段。\n另一段\n后记'
  const source = project(text)
  const start = text.indexOf('重复片段') + 1
  const anchor = captureAnchor(source, start, start + '重复片段。\n另一段'.length, 'r1')!
  expect(locateAnchor(project('插入一行\n' + text), anchor, 'r2')?.from).toBe(start + 5)
  expect(
    locateAnchor(project('重复片段。\n另一段\n同一个重复片段。\n另一段'), anchor, 'r3'),
  ).toBeNull()
  expect(locateAnchor(project(text.replace('另一段', '完全不同')), anchor, 'r4')).toBeNull()
})
it('uses a bounded history and does not include old alternatives or unselected diary text', () => {
  const service = { ...newService('openai'), model: 'model-x' }
  const role = { ...newRole(), instructions: '我是虚构角色' }
  const question = { ...echoMessage('question', '前一问'), sentContent: '上一问已确认发送的引用' }
  const history = [
    echoMessage('question', '更旧的问题'),
    question,
    { ...echoMessage('answer', '旧版本'), selected: false },
    echoMessage('answer', '当前答案'),
  ]
  const snapshot = buildEchoRequest(
    service,
    role,
    history,
    '1',
    'none',
    null,
    '整个日记',
    '现在的问题',
  )
  expect(snapshot.messages).toEqual([
    { role: 'system', content: '我是虚构角色' },
    { role: 'user', content: '上一问已确认发送的引用' },
    { role: 'assistant', content: '当前答案' },
    { role: 'user', content: '现在的问题' },
  ])
  expect(snapshot.protocol).toBe('responses')
  expect(
    buildEchoRequest(
      { ...service, protocol: 'chat' },
      role,
      history,
      '0',
      'whole',
      null,
      '整篇合成正文',
      '提问',
    ).messages.at(-1)?.content,
  ).toContain('整篇合成正文')
})
it('loads without creating files and preserves the latest draft across failed and concurrent saves', async () => {
  let file: SidecarFile | null = null
  let fail = true
  let calls = 0
  let release: () => void = () => {}
  const gateway: SidecarGateway = {
    read: async () => ({ file, diaryId: null }),
    save: async (input) => {
      calls++
      if (fail) throw Error('磁盘不可写')
      expect(input.root).toBe('/fixture-a')
      expect(input.expectedRevision).toBe(file?.revision ?? null)
      if (calls === 2)
        await new Promise<void>((resolve) => {
          release = resolve
        })
      file = { json: input.json, revision: 'r' + calls }
      return file
    },
  }
  const store = new SidecarSession(gateway, '/fixture-a', null, emptyFootprints, decodeFootprints)
  await store.load()
  expect(calls).toBe(0)
  store.update((d) => ({ ...d, items: [newFootprint('最早名称', null)] }))
  expect(await store.flush()).toBe(false)
  expect(store.getSnapshot()).toMatchObject({ dirty: true, error: '磁盘不可写' })
  fail = false
  const saving = store.flush()
  store.update((d) => ({ ...d, items: [{ ...d.items[0]!, name: '最新名称' }] }))
  release()
  expect(await saving).toBe(true)
  expect(calls).toBe(3)
  expect(store.getSnapshot().value.items[0]?.name).toBe('最新名称')
  expect(store.getSnapshot().dirty).toBe(false)
})
it('retains detached echo text and protects unknown sidecar versions', async () => {
  let raw = {
    ...emptyEcho('old-id'),
    threads: [
      {
        id: 'thread',
        name: '原日记回应',
        roleId: '',
        anchor: null,
        messages: [echoMessage('answer', '保留')],
      },
    ],
  }
  const store = new SidecarSession(
    {
      read: async () => ({
        file: { json: JSON.stringify(raw), revision: 'outdated' },
        diaryId: 'another-id',
      }),
      save: async () => {
        throw Error('unexpected write')
      },
    },
    '/fixture',
    '2026-12-13',
    emptyEcho,
    decodeEcho,
  )
  await store.load()
  expect(store.getSnapshot().detached).toBe(true)
  expect(store.update((v) => ({ ...v, threads: [] }))).toBe(false)
  expect(store.getSnapshot().value.threads[0]?.messages[0]?.body).toBe('保留')
  raw = { ...raw, version: 9 as 1 }
  await store.load()
  expect(store.getSnapshot().error).toContain('版本未知')
  expect(store.getSnapshot().value.threads[0]?.messages[0]?.body).toBe('保留')
})
