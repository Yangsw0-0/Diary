import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { SettingsRow } from '@/shared/UiPatterns'
import { Button } from '@/components/ui/button'

const keys = [
  'diary.accentColor.v1',
  'diary.appearance.v1',
  'diary.typewriter.v1',
  'diary.nodeColors.v1',
  'diary.sparkColors.v1',
  'diary.fonts.v1',
  'diary.footprints.view',
  'diary.nodeTimelineHeight.v1',
]

export function DisplayBackup() {
  const [message, notify] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(backup: boolean) {
    setBusy(true)
    let count = 0
    try {
      if (backup) {
        const values: Record<string, string> = {}
        for (const key of keys) {
          const value = localStorage.getItem(key)
          if (value !== null) values[key] = value
        }
        if (!Object.keys(values).length) {
          notify('没有可备份的界面偏好。')
          return
        }
        await invoke('backup_display_preferences', { values })
        notify('界面偏好已备份到本机。')
      } else {
        const values = await invoke<Record<string, string>>('read_display_preferences')
        for (const key of keys) {
          const value = values[key]
          if (typeof value === 'string' && localStorage.getItem(key) === null) {
            localStorage.setItem(key, value)
            count++
          }
        }
        notify(
          count ? '已补回 ' + count + ' 项偏好，请保存工作并重启应用。' : '没有缺失的界面偏好。',
        )
      }
    } catch {
      notify(
        backup
          ? '备份失败，请检查本机配置目录。'
          : count
            ? '部分偏好已补回，请检查本机存储空间。'
            : '无法恢复，请确认已有有效备份。',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <SettingsRow
        title="本机界面偏好"
        description="备份会替换上次的界面备份。恢复仅补回缺失项，不含日记、AI 配置或凭据。"
      >
        <Button variant="outline" disabled={busy} onClick={() => run(true)}>
          备份界面偏好
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => run(false)}>
          补回缺失项
        </Button>
      </SettingsRow>
      {message && (
        <p role="status" className="storage-summary">
          {message}
        </p>
      )}
    </>
  )
}
