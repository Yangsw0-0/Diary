import { DisplayBackup } from './DisplayBackup'
import { StorageReport } from './StorageReport'
import { SettingsRow } from '@/shared/UiPatterns'
import { Button } from '@/components/ui/button'
import type { SettingsContentProps } from './settingsTypes'
import { FolderOpen } from 'lucide-react'
export function StorageSettings({ root, choosingRoot, onChooseRoot }: SettingsContentProps) {
  return (
    <>
      <SettingsRow title="日记文件夹" description="日记、附件与灵感保存在你选择的文件夹中。">
        <code className="storage-root">{root ?? '尚未选择'}</code>{' '}
        <Button variant="outline" onClick={onChooseRoot} disabled={choosingRoot}>
          <FolderOpen aria-hidden="true" />
          {choosingRoot ? '正在选择…' : '更换文件夹'}
        </Button>
      </SettingsRow>
      {root && <StorageReport key={root} root={root} />}
      <DisplayBackup />
    </>
  )
}
