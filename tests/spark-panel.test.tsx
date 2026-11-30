import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createApp } from '@/app/bootstrap'
import { AppShell } from '@/app/AppShell'
import type { SparkFile } from '@/domain/SparkRepository'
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
    <AppShell registry={app.registry} session={app.services.session} spark={app.services.spark} />,
  )
  return { app, save }
}
it('creates, edits, adds/removes attributes and shows only title/properties on the board; history opens details', async () => {
  const user = userEvent.setup(),
    { app } = fixture()
  await user.click(screen.getByRole('button', { name: '灵感' }))
  await user.click(await screen.findByRole('button', { name: '新建灵感' }))
  const title = await screen.findByLabelText('灵感标题')
  await user.type(title, '突然的想法')
  await user.type(screen.getByLabelText('灵感正文'), '不应出现在未打开卡片上的正文')
  await user.type(screen.getByLabelText('属性值 分类'), '产品')
  await user.click(screen.getByRole('button', { name: '移除属性 重要度' }))
  await user.type(screen.getByLabelText('新属性名称'), '关联')
  await user.click(screen.getByRole('button', { name: '添加属性' }))
  await user.type(screen.getByLabelText('属性值 关联'), '研究')
  await user.type(screen.getByLabelText('新属性名称'), '分类')
  await user.click(screen.getByRole('button', { name: '添加属性' }))
  expect(screen.getByRole('alert')).toHaveTextContent('重复')
  await user.click(screen.getByRole('button', { name: '返回灵感列表' }))
  expect(screen.queryByLabelText('灵感正文')).not.toBeInTheDocument()
  expect(screen.queryByText('不应出现在未打开卡片上的正文')).not.toBeInTheDocument()
  const card = screen.getByRole('button', { name: /突然的想法/ })
  expect(card).toHaveTextContent('产品')
  expect(card).not.toHaveTextContent('重要度')
  await user.click(screen.getByRole('button', { name: '返回上一页面' }))
  expect(await screen.findByLabelText('灵感正文')).toHaveValue('不应出现在未打开卡片上的正文')
  expect(await app.services.spark.flush()).toBe(true)
  vi.spyOn(window, 'confirm').mockReturnValueOnce(false)
  await user.click(screen.getByRole('button', { name: '删除灵感…' }))
  expect(app.services.spark.getSnapshot().document.notes).toHaveLength(1)
  vi.mocked(window.confirm).mockReturnValue(true)
  await user.click(screen.getByRole('button', { name: '删除灵感…' }))
  await waitFor(() => expect(app.services.spark.getSnapshot().document.notes).toHaveLength(0))
  await app.services.spark.flush()
  app.services.spark.reset()
})
it('keeps drafts editable internally but blocks leaving Spark when save fails', async () => {
  const user = userEvent.setup(),
    { app } = fixture(true)
  await user.click(screen.getByRole('button', { name: '灵感' }))
  await user.click(await screen.findByRole('button', { name: '新建灵感' }))
  await user.type(await screen.findByLabelText('灵感标题'), '保留草稿')
  await user.click(screen.getByRole('button', { name: '日记' }))
  expect(screen.getByRole('button', { name: '灵感' })).toHaveAttribute('aria-current', 'page')
  expect(app.services.spark.getSnapshot().dirty).toBe(true)
  await user.click(screen.getByRole('button', { name: '返回灵感列表' }))
  await user.click(screen.getByRole('button', { name: /保留草稿/ }))
  expect(screen.getByLabelText('灵感标题')).toHaveValue('保留草稿')
  await user.type(screen.getByLabelText('灵感正文'), '仍可继续编辑')
  expect(app.services.spark.getSnapshot().document.notes[0]?.body).toBe('仍可继续编辑')
  app.services.spark.reset()
})
