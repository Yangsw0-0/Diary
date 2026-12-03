import { SettingsRow } from '@/shared/UiPatterns'
import { Button } from '@/components/ui/button'
import type { SettingsContentProps } from './settingsTypes'
import { BookOpenText } from 'lucide-react'
export function HelpSettings({ onOpenHelp }: SettingsContentProps) {
  return (
    <>
      <SettingsRow title="使用说明" description="查看功能、操作与备份说明。">
        {' '}
        <Button variant="outline" onClick={() => onOpenHelp()}>
          <BookOpenText aria-hidden="true" />
          打开使用说明
        </Button>
      </SettingsRow>
    </>
  )
}
