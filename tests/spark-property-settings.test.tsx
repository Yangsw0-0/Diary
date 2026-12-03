import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SparkSession } from '@/application/SparkSession'
import { SettingsPanel } from '@/features/settings/SettingsPanel'
import { SparkPropertyInput } from '@/features/spark/SparkPropertyInput'
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
it('creates typed reusable definitions/options and changes default separately from existing notes', async () => {
  const session = new SparkSession({
    read: async () => null,
    save: async (json) => ({ json, revision: 'r' }),
  })
  await session.ensureLoaded()
  const note = session.add(),
    error = vi.fn()
  render(
    <SettingsPanel
      spark={session}
      root="/fake"
      choosingRoot={false}
      theme="light"
      onError={error}
    />,
  )
  const user = userEvent.setup()
  await user.click(screen.getByRole('tab', { name: '灵感属性' }))
  await user.click(screen.getByRole('button', { name: '新增属性' }))
  await user.type(screen.getByLabelText('属性名称'), '阶段')
  await user.selectOptions(screen.getByLabelText('属性类型'), 'list')
  for (const value of ['探索', '实践']) {
    await user.type(screen.getByLabelText('新候选项'), value)
    await user.click(screen.getByRole('button', { name: '添加' }))
  }
  await user.click(screen.getByRole('button', { name: '应用更改' }))
  const definition = session.getSnapshot().document.definitions.find((d) => d.name === '阶段')!
  expect(definition.type).toBe('list')
  expect(definition.options).toEqual(['探索', '实践'])
  expect(
    session
      .getSnapshot()
      .document.notes.find((n) => n.id === note)!
      .properties.some((p) => p.definitionId === definition.id),
  ).toBe(false)
  await user.click(screen.getByLabelText('新便签默认包含 阶段'))
  expect(session.getSnapshot().document.defaultDefinitionIds).not.toContain(definition.id)
  expect(error).not.toHaveBeenCalled()
  session.reset()
})
it('uses date/list/color inputs and retains a visible recoverable incompatible original value', async () => {
  const user = userEvent.setup(),
    change = vi.fn(),
    preserve = vi.fn()
  const { rerender } = render(
    <SparkPropertyInput
      disabled={false}
      property={{
        id: 'p',
        definitionId: 'd',
        name: '提醒',
        type: 'date',
        options: [],
        value: '原始文字',
      }}
      onChange={change}
      onPreserve={preserve}
    />,
  )
  expect(screen.getByRole('status')).toHaveTextContent('原始文字')
  expect(screen.getByLabelText('属性值 提醒')).toHaveAttribute('type', 'date')
  await user.click(screen.getByRole('button', { name: '保留为文本' }))
  expect(preserve).toHaveBeenCalledOnce()
  rerender(
    <SparkPropertyInput
      disabled={false}
      property={{
        id: 'p',
        definitionId: 'd',
        name: '提醒',
        type: 'list',
        options: ['A', 'B'],
        value: '',
      }}
      onChange={change}
      onPreserve={preserve}
    />,
  )
  await user.selectOptions(screen.getByLabelText('属性值 提醒'), 'B')
  expect(change).toHaveBeenCalledWith('B')
  rerender(
    <SparkPropertyInput
      disabled={false}
      property={{ id: 'p', definitionId: 'd', name: '提醒', type: 'color', options: [], value: '' }}
      onChange={change}
      onPreserve={preserve}
    />,
  )
  expect(screen.getByLabelText('属性值 提醒')).toHaveValue('#808080')
  expect(screen.getByText('未填写')).toBeInTheDocument()
  rerender(
    <SparkPropertyInput
      disabled={false}
      property={{
        id: 'p',
        definitionId: 'd',
        name: '提醒',
        type: 'color',
        options: ['#FFFFFF'],
        value: '#ffffff',
      }}
      onChange={change}
      onPreserve={preserve}
    />,
  )
  expect(screen.getByLabelText('属性值 提醒')).toHaveValue('#FFFFFF')
})
