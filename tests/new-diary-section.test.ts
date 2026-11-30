import { EditorView } from '@milkdown/kit/prose/view'
import { expect, it, vi } from 'vitest'
import { appendEmptyHeading } from '@/application/NewDiarySection'
import { DiarySession, todayDate } from '@/application/DiarySession'
import { DiaryService } from '@/application/DiaryService'
import { CrepeEditorAdapter } from '@/infrastructure/CrepeEditorAdapter'

it('preserves the exact source prefix, leaves two empty lines and reuses a pending H2', () => {
  const source = '# 2026-11-30\n\n## 已有\n原正文  '
  const next = appendEmptyHeading(source)
  expect(next).toBe(source + '\n\n\n##\n')
  expect(appendEmptyHeading(next)).toBe(next)
  expect(() => appendEmptyHeading('# 2026-11-30\n```\nunclosed')).toThrow('未闭合')
})
it('creates today with H2, appends after existing content, captures pending input and keeps failed-save drafts', async () => {
  const date = todayDate()
  let entry = { date, markdown: `# ${date}\n\n原文`, revision: 'r0' }
  const save = vi.fn(async () => {
    throw Error('不可写')
  })
  const session = new DiarySession(
    new DiaryService({
      list: async () => ({ entries: [entry], failures: [] }),
      read: async () => entry,
      save,
    }),
    60000,
  )
  await session.load()
  await session.open(date)
  session.connectEditor(date, () => entry.markdown + '实时输入')
  expect(await session.createSection()).toBe(true)
  expect(session.getSnapshot().selected?.markdown).toBe(entry.markdown + '实时输入\n\n\n##\n')
  const draft = session.getSnapshot().selected!.markdown
  session.connectEditor(date, () => null)
  expect(await session.createSection()).toBe(true)
  expect(session.getSnapshot().selected?.markdown).toBe(draft)
  expect(await session.flush()).toBe(false)
  expect(session.getSnapshot().selected?.markdown).toBe(draft)
  session.reset()
  const fresh = new DiarySession(
    new DiaryService({
      list: async () => ({ entries: [], failures: [] }),
      read: async () => entry,
      save,
    }),
    60000,
  )
  await fresh.load()
  expect(await fresh.createSection()).toBe(true)
  expect(fresh.getSnapshot().selected?.markdown).toMatch(/\n\n\n##\n$/)
  fresh.setComposing(true)
  expect(await fresh.createSection()).toBe(false)
  fresh.reset()
})
it('uses an actual H2 selection in Crepe; typed content serializes as H2 rather than the date heading', async () => {
  const root = document.createElement('div')
  document.body.append(root)
  const dispatch = vi.spyOn(EditorView.prototype, 'dispatch')
  const adapter = new CrepeEditorAdapter()
  try {
    await adapter.mount(root, appendEmptyHeading('# 2026-11-30\n\n## 旧标题\n原文'), () => {})
    expect(root.querySelectorAll('.ProseMirror > h2')).toHaveLength(2)
    expect(adapter.getMarkdown()).toMatch(/^##[ \t]*$/m)
    expect(adapter.focusLastEmptyHeading()).toBe(true)
    const selection = window.getSelection()!
    const parent =
      selection.anchorNode instanceof Element
        ? selection.anchorNode
        : selection.anchorNode?.parentElement
    expect(parent?.closest('h2')).toBe(root.querySelector('.ProseMirror > h2:last-of-type'))
    const view = dispatch.mock.contexts.at(-1)! as EditorView
    view.dispatch(view.state.tr.insertText('新话题'))
    expect(adapter.getMarkdown()).toMatch(/^## 新话题$/m)
    expect(root.querySelector('h1')).toHaveTextContent('2026-11-30')
    expect(adapter.capturePendingMarkdown()).toContain('新话题')
  } finally {
    await adapter.destroy()
    root.remove()
    dispatch.mockRestore()
  }
})
