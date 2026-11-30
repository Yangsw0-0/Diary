import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createApp } from '@/app/bootstrap'
import { AppShell } from '@/app/AppShell'
import type { SparkFile } from '@/domain/SparkRepository'
import { summaryLines } from '@/features/spark/SparkCard'
vi.mock('@/features/diary/CrepeEditor', () => ({ CrepeEditor: () => null }))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
function fixture(fail = false) {
  let file: SparkFile | null = null
  const save = vi.fn(async (json: string) => {
    if (fail) throw Error('灵感不可写')
    file = { json, revision: crypto.randomUUID() }
    return file
  })
  const app = createApp(
    {
      list: async () => ({ entries: [], failures: [] }),
      read: async () => {
        throw Error('unused')
      },
      save: async () => {
        throw Error('unused')
      },
    },
    undefined,
    undefined,
    undefined,
    undefined,
    { read: async () => file, save },
  )
  render(
    <AppShell
      registry={app.registry}
      session={app.services.session}
      spark={app.services.spark}
      sparkPalette={app.services.sparkPalette}
    />,
  )
  return { app, save }
}
it('saves before returning, shows responsive summaries, changes slot without opening, deletes via keyboard menu with confirmation', async () => {
  const user = userEvent.setup(),
    { app } = fixture()
  await user.click(screen.getByRole('button', { name: '灵感' }))
  await user.click(await screen.findByRole('button', { name: '新建灵感' }))
  await user.type(await screen.findByLabelText('灵感标题'), '突然的想法')
  await user.type(screen.getByLabelText('灵感正文'), '可预览的正文')
  expect(screen.queryByText('灵感详情')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '删除灵感…' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '移除属性 重要度' }))
  await user.click(screen.getByRole('button', { name: '保存' }))
  expect(await screen.findByRole('button', { name: '打开灵感 突然的想法' })).toHaveTextContent(
    '可预览的正文',
  )
  await user.click(screen.getByRole('button', { name: '便签背景 3' }))
  expect(app.services.spark.getSnapshot().document.notes[0]?.colorSlot).toBe(2)
  expect(screen.queryByLabelText('灵感正文')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '灵感操作 突然的想法' }))
  vi.spyOn(window, 'confirm').mockReturnValueOnce(false)
  await user.click(await screen.findByRole('menuitem', { name: '删除灵感…' }))
  expect(app.services.spark.getSnapshot().document.notes).toHaveLength(1)
  await user.click(screen.getByRole('button', { name: '灵感操作 突然的想法' }))
  vi.mocked(window.confirm).mockReturnValue(true)
  await user.click(await screen.findByRole('menuitem', { name: '删除灵感…' }))
  await waitFor(() => expect(app.services.spark.getSnapshot().document.notes).toHaveLength(0))
  expect(app.services.spark.getSnapshot().dirty).toBe(false)
  app.services.spark.reset()
})
it('stays in detail with draft/error when explicit save fails and still allows editing', async () => {
  const user = userEvent.setup(),
    { app } = fixture(true)
  await user.click(screen.getByRole('button', { name: '灵感' }))
  await user.click(await screen.findByRole('button', { name: '新建灵感' }))
  await user.type(await screen.findByLabelText('灵感标题'), '保留草稿')
  await user.click(screen.getByRole('button', { name: '保存' }))
  expect(screen.getByLabelText('灵感标题')).toHaveValue('保留草稿')
  expect(screen.getByRole('alert')).toHaveTextContent('不可写')
  await user.type(screen.getByLabelText('灵感正文'), '仍可继续编辑')
  await user.click(screen.getByRole('button', { name: '日记' }))
  expect(screen.getByRole('button', { name: '灵感' })).toHaveAttribute('aria-current', 'page')
  app.services.spark.reset()
})
it('computes summary lines from available geometry, not character count', () => {
  expect(summaryLines(100, 25)).toBe(4)
  expect(summaryLines(49, 25)).toBe(1)
  expect(summaryLines(0, 20)).toBe(0)
})

it('right-click menu targets the clicked card without opening it or deleting its neighbor', async () => {
  const { fireEvent } = await import('@testing-library/react')
  const user = userEvent.setup(),
    { app } = fixture()
  await user.click(screen.getByRole('button', { name: '灵感' }))
  for (const title of ['卡片A', '卡片B']) {
    await user.click(await screen.findByRole('button', { name: '新建灵感' }))
    await user.type(await screen.findByLabelText('灵感标题'), title)
    await user.click(screen.getByRole('button', { name: '保存' }))
  }
  fireEvent.contextMenu(screen.getByRole('button', { name: '打开灵感 卡片A' }), {
    button: 2,
    clientX: 100,
    clientY: 100,
  })
  expect(screen.queryByLabelText('灵感正文')).not.toBeInTheDocument()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await user.click(await screen.findByRole('menuitem', { name: '删除灵感…' }))
  await waitFor(() =>
    expect(app.services.spark.getSnapshot().document.notes.map((n) => n.title)).toEqual(['卡片B']),
  )
  app.services.spark.reset()
})
