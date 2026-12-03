import { afterEach, expect, it, vi } from 'vitest'
import { render, screen, cleanup, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SparkSession } from '@/application/SparkSession'
import { ThemePalette } from '@/application/ThemePalette'
import { SettingsPanel } from '@/features/settings/SettingsPanel'
import { SparkCard } from '@/features/spark/SparkCard'
import { defaultSparkColors } from '@/application/SparkPalette'
import { ActionMenu } from '@/shared/ActionMenu'
import { useState } from 'react'
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
function fixture(fails = false) {
  const repo = {
    read: async () => null,
    save: vi.fn(async (json: string) => {
      if (fails) throw Error('模拟不可写')
      return { json, revision: 'r' }
    }),
  }
  return { repo, session: new SparkSession(repo) }
}
function settings(session: SparkSession) {
  render(
    <SettingsPanel
      initialCategory="spark"
      spark={session}
      root="/test"
      choosingRoot={false}
      theme="light"
      onError={vi.fn()}
    />,
  )
}
it('shows a compact list; modal candidates apply once without blur writes and cancellation discards only unsubmitted fields', async () => {
  const user = userEvent.setup(),
    { session, repo } = fixture()
  await session.ensureLoaded()
  settings(session)
  expect(screen.queryByLabelText('属性名称')).not.toBeInTheDocument()
  expect(screen.getByRole('table')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '新增属性' }))
  await user.type(screen.getByLabelText('属性名称'), '计划')
  await user.selectOptions(screen.getByLabelText('属性类型'), 'list')
  for (const value of ['阅读', '写作']) {
    await user.type(screen.getByLabelText('新候选项'), value)
    await user.click(screen.getByRole('button', { name: '添加' }))
  }
  expect(repo.save).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: '应用更改' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(
    session.getSnapshot().document.definitions.find((d) => d.name === '计划')?.options,
  ).toEqual(['阅读', '写作'])
  expect(repo.save).toHaveBeenCalledTimes(1)
  await user.click(screen.getByRole('button', { name: '新增属性' }))
  await user.type(screen.getByLabelText('属性名称'), '不要保存')
  await user.click(screen.getByRole('button', { name: '取消' }))
  expect(session.getSnapshot().document.definitions.some((d) => d.name === '不要保存')).toBe(false)
  session.reset()
})
it('keeps the same new definition on failed save retry', async () => {
  const user = userEvent.setup(),
    { session, repo } = fixture(true)
  await session.ensureLoaded()
  settings(session)
  await user.click(screen.getByRole('button', { name: '新增属性' }))
  await user.type(screen.getByLabelText('属性名称'), '新属性')
  await user.click(screen.getByRole('button', { name: '应用更改' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('不可写')
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  repo.save.mockImplementation(async (json) => ({ json, revision: 'ok' }))
  await user.click(screen.getByRole('button', { name: '应用更改' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(
    session.getSnapshot().document.definitions.filter((d) => d.name === '新属性'),
  ).toHaveLength(1)
  session.reset()
})
it('applies definition changes atomically, preserves incompatible old values and rejects duplicate names without partial changes', async () => {
  const { session } = fixture()
  await session.ensureLoaded()
  const id = session.configureDefinition(null, { name: '想法', type: 'text', options: [] }, true)
  const noteId = session.add()
  const note = session.getSnapshot().document.notes.find((n) => n.id === noteId)!
  session.edit(noteId, {
    properties: note.properties.map((p) =>
      p.definitionId === id ? { ...p, value: '暂时无法决定日期' } : p,
    ),
  })
  session.configureDefinition(id, { name: '提醒日期', type: 'date', options: [] }, false)
  const changed = session.getSnapshot().document
  expect(changed.defaultDefinitionIds).not.toContain(id)
  expect(changed.notes[0]?.properties.find((p) => p.definitionId === id)).toMatchObject({
    name: '提醒日期',
    type: 'date',
    value: '暂时无法决定日期',
  })
  expect(() =>
    session.configureDefinition(null, { name: '提醒日期', type: 'text', options: [] }, true),
  ).toThrow()
  expect(session.getSnapshot().document).toBe(changed)
  session.reset()
})
it('does not overwrite a definition changed while its editor is open', async () => {
  const { session, repo } = fixture(),
    user = userEvent.setup()
  await session.ensureLoaded()
  settings(session)
  await user.click(screen.getByRole('button', { name: /^日期$/ }))
  const definition = session.getSnapshot().document.definitions.find((d) => d.name === '日期')!
  session.updateDefinition(definition.id, { name: '外部更改' })
  await user.type(screen.getByLabelText('属性名称'), '本地更改')
  await user.click(screen.getByRole('button', { name: '应用更改' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('已在其他位置更改')
  expect(session.getSnapshot().document.definitions.find((d) => d.id === definition.id)?.name).toBe(
    '外部更改',
  )
  expect(repo.save).not.toHaveBeenCalled()
  session.reset()
})
it('supports keyboard menu movement and returns focus to the originating list item', async () => {
  function Harness() {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button onClick={() => setOpen(true)}>打开操作</button>
        {open && (
          <ActionMenu x={20} y={20} onClose={() => setOpen(false)}>
            <button role="menuitem">第一项</button>
            <button role="menuitem">第二项</button>
          </ActionMenu>
        )}
      </>
    )
  }
  render(<Harness />)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: '打开操作' }))
  expect(screen.getByRole('menuitem', { name: '第一项' })).toHaveFocus()
  await user.keyboard('{ArrowDown}')
  expect(screen.getByRole('menuitem', { name: '第二项' })).toHaveFocus()
  await user.keyboard('{Home}{Escape}')
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: '打开操作' })).toHaveFocus()
})
it('does not add local Chinese IME candidates or apply while composing', async () => {
  const { fireEvent } = await import('@testing-library/react'),
    user = userEvent.setup(),
    { session, repo } = fixture()
  await session.ensureLoaded()
  settings(session)
  await user.click(screen.getByRole('button', { name: '新增属性' }))
  const name = screen.getByLabelText('属性名称')
  fireEvent.compositionStart(name)
  fireEvent.change(name, { target: { value: '主题' } })
  await user.click(screen.getByRole('button', { name: '应用更改' }))
  expect(repo.save).not.toHaveBeenCalled()
  fireEvent.compositionEnd(name)
  await user.click(screen.getByRole('button', { name: '应用更改' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  session.reset()
})
it('derives light/dark primary, selection and focus tokens without changing user preferences or content colors', () => {
  const storage = { getItem: () => '#e9a9bb' }
  for (const dark of [false, true])
    for (const color of ['#e9a9bb', '#a7c9ea', '#ff0000', '#ffffff', '#000000']) {
      const t = ThemePalette.tokens(color, dark)
      expect(t['--diary-theme-color']).toBe(color)
      expect(
        ThemePalette.contrast(t['--primary']!, dark ? '#171717' : '#ffffff'),
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        ThemePalette.contrast(t['--primary']!, t['--primary-foreground']!),
      ).toBeGreaterThanOrEqual(4.5)
      expect(t['--diary-brand']).toBe(t['--primary'])
      expect(t['--primary-foreground']).toMatch(/^#(?:000000|ffffff)$/)
      expect(t['--sidebar-accent']).toBe(t['--accent'])
      expect(t['--ring']).toMatch(/^#[\da-f]{6}$/)
    }
  expect(ThemePalette.load(storage)).toBe('#e9a9bb')
})
it('caps card metadata without internal scrolling, keeps stored colors and exposes full reading through opening', async () => {
  const { session } = fixture()
  await session.ensureLoaded()
  const id = session.add()
  for (let i = 0; i < 5; i++) {
    const d = session.define({ name: '属性' + i, type: 'text', options: [] })
    session.attach(id, d)
  }
  const n = session.getSnapshot().document.notes[0]!
  session.edit(id, { properties: n.properties.map((p) => ({ ...p, value: '已填写' })) })
  const note = session.getSnapshot().document.notes[0]!,
    open = vi.fn()
  const { container } = render(
    <SparkCard
      note={note}
      colors={defaultSparkColors}
      onOpen={open}
      onColor={vi.fn()}
      onDelete={vi.fn()}
      disabled={false}
    />,
  )
  expect(container.querySelectorAll('dl dt')).toHaveLength(3)
  expect(screen.getByText(/项 · 打开查看/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /打开灵感/ }))
  expect(open).toHaveBeenCalledOnce()
  expect(within(container).getByRole('button', { name: '灵感操作 未命名灵感' })).toBeInTheDocument()
  session.reset()
})
