import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { invoke } from '@tauri-apps/api/core'
import { StorageReport } from '@/features/settings/StorageReport'
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})
it('counts on demand and keeps recovery files separate', async () => {
  const user = userEvent.setup()
  vi.mocked(invoke).mockResolvedValue({
    root: '/fixture',
    groups: { entries: { files: 1, bytes: 1024 }, temporary: { files: 1, bytes: 1024 } },
    skipped: 1,
    recovery: ['.diary-1.tmp'],
  })
  render(<StorageReport root="/fixture" />)
  expect(invoke).not.toHaveBeenCalled()
  await user.click(screen.getByText('统计用量'))
  expect(screen.getByRole('status')).toHaveTextContent('2 KiB')
  expect(screen.getByText('.diary-1.tmp')).toBeInTheDocument()
  expect(screen.getByText(/已跳过/)).toBeInTheDocument()
  expect(invoke).toHaveBeenCalledWith('storage_report')
})
it('does not expose results from a different workspace', async () => {
  vi.mocked(invoke).mockResolvedValue({ root: '/other' })
  render(<StorageReport root="/fixture" />)
  await userEvent.click(screen.getByText('统计用量'))
  expect(screen.getByRole('alert')).toBeInTheDocument()
})

it('backs up only display preferences and restores only missing keys', async () => {
  const user = userEvent.setup()
  const { DisplayBackup } = await import('@/features/settings/DisplayBackup')
  localStorage.clear()
  localStorage.setItem('diary.typewriter.v1', 'true')
  localStorage.setItem('diary.echo.preferences.v1', 'private')
  render(<DisplayBackup />)
  await user.click(screen.getByText('备份界面偏好'))
  expect(invoke).toHaveBeenCalledWith('backup_display_preferences', {
    values: { 'diary.typewriter.v1': 'true' },
  })
  vi.mocked(invoke).mockResolvedValue({
    'diary.typewriter.v1': 'false',
    'diary.accentColor.v1': '#ffffff',
    unrelated: 'no',
  })
  await user.click(screen.getByText('补回缺失项'))
  expect(localStorage.getItem('diary.typewriter.v1')).toBe('true')
  expect(localStorage.getItem('diary.accentColor.v1')).toBe('#ffffff')
  expect(localStorage.getItem('unrelated')).toBeNull()
  localStorage.clear()
})
