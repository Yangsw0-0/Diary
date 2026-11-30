vi.mock('@/features/wordcloud/WordSphere', () => ({ WordSphere: () => null }))
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoot } from '@/app/AppRoot'
import { createApp } from '@/app/bootstrap'
import type { DiaryRepository } from '@/domain/DiaryRepository'
import type { WorkspaceGateway } from '@/application/WorkspaceService'

let onClose: ((event: { preventDefault: () => void }) => void) | undefined
const destroy = vi.fn()

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: vi.fn() }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    onCloseRequested: async (handler: typeof onClose) => {
      onClose = handler
      return () => {}
    },
    destroy,
  }),
}))
vi.mock('@/features/diary/CrepeEditor', () => ({
  CrepeEditor: ({ markdown }: { markdown: string }) => <pre>{markdown}</pre>,
}))

afterEach(() => {
  cleanup()
  destroy.mockClear()
  onClose = undefined
})

it('offers a deliberate discard-and-close path when saving fails', async () => {
  const gateway: WorkspaceGateway = {
    getStatus: async () => ({ root: '/chosen', configuredRoot: '/chosen', issue: null }),
    chooseRoot: async () => null,
  }
  const repo: DiaryRepository = {
    list: async () => ({ entries: [], failures: [] }),
    read: async () => {
      throw new Error('unused')
    },
    save: async () => {
      throw new Error('磁盘不可写')
    },
  }
  render(<AppRoot {...createApp(repo, gateway)} />)
  await userEvent.setup().click(await screen.findByRole('button', { name: '新建今日日记' }))
  await waitFor(() => expect(onClose).toBeDefined())
  const preventDefault = vi.fn()
  onClose!({ preventDefault })
  expect(preventDefault).toHaveBeenCalled()
  const dialog = await screen.findByRole('dialog', { name: '未保存的日记' })
  expect(dialog).toHaveTextContent('磁盘不可写')
  await userEvent.setup().click(screen.getByRole('button', { name: '放弃草稿并关闭' }))
  await waitFor(() => expect(destroy).toHaveBeenCalledTimes(1))
})

it('protects unsaved cloud content on native close and allows explicit discard', async () => {
  const gateway: WorkspaceGateway = {
    getStatus: async () => ({ root: '/chosen', configuredRoot: '/chosen', issue: null }),
    chooseRoot: async () => null,
  }
  const repo: DiaryRepository = {
    list: async () => ({ entries: [], failures: [] }),
    read: async () => {
      throw new Error('unused')
    },
    save: async () => {
      throw new Error('unused')
    },
  }
  const app = createApp(repo, gateway, undefined, undefined, {
    read: async () => null,
    save: async () => {
      throw new Error('词云写入失败')
    },
  })
  render(<AppRoot {...app} />)
  await screen.findByRole('button', { name: '词云' })
  await app.services.wordCloud.ensureLoaded()
  app.services.wordCloud.add('不能丢失')
  await waitFor(() => expect(onClose).toBeDefined())
  const preventDefault = vi.fn()
  onClose!({ preventDefault })
  expect(preventDefault).toHaveBeenCalled()
  expect(await screen.findByRole('dialog', { name: '未保存的日记' })).toHaveTextContent(
    '词云写入失败',
  )
  expect(destroy).not.toHaveBeenCalled()
  expect(app.services.wordCloud.getSnapshot().dirty).toBe(true)
  await userEvent.setup().click(screen.getByRole('button', { name: '放弃草稿并关闭' }))
  await waitFor(() => expect(destroy).toHaveBeenCalledOnce())
})

it('protects Spark drafts on native close and refuses a workspace change when Spark saving fails', async () => {
  const user = userEvent.setup()
  const chooseRoot = vi.fn(async () => ({ root: '/other', configuredRoot: '/other', issue: null }))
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
    {
      getStatus: async () => ({ root: '/chosen', configuredRoot: '/chosen', issue: null }),
      chooseRoot,
    },
    undefined,
    undefined,
    undefined,
    {
      read: async () => null,
      save: async () => {
        throw Error('灵感磁盘不可写')
      },
    },
  )
  render(<AppRoot {...app} />)
  await user.click(await screen.findByRole('button', { name: '灵感' }))
  await user.click(await screen.findByRole('button', { name: '新建灵感' }))
  await user.type(await screen.findByLabelText('灵感标题'), '需要保留的灵感')
  const preventDefault = vi.fn()
  onClose!({ preventDefault })
  expect(preventDefault).toHaveBeenCalled()
  const dialog = await screen.findByRole('dialog', { name: '未保存的日记' })
  expect(dialog).toHaveTextContent('灵感磁盘不可写')
  await user.click(screen.getByRole('button', { name: '继续编辑' }))
  await user.click(screen.getByRole('button', { name: '设置' }))
  await user.click(screen.getByRole('tab', { name: '文件与存储' }))
  await user.click(screen.getByRole('button', { name: '更换文件夹' }))
  expect(chooseRoot).not.toHaveBeenCalled()
  expect(app.services.spark.getSnapshot().document.notes[0]?.title).toBe('需要保留的灵感')
  expect(destroy).not.toHaveBeenCalled()
  app.services.spark.reset()
})
