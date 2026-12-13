import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Dialog } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { decodeEcho, type EchoDocument } from '@/domain/Echo'
import { appMessage } from '@/infrastructure/SidecarGateway'

export function EchoRecovery({
  root,
  close,
  restore,
}: {
  root: string
  close: () => void
  restore: (document: EchoDocument) => Promise<boolean>
}) {
  const [rows, setRows] = useState<{ key: string; date: string }[]>([])
  const [selection, setSelection] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [applied, setApplied] = useState(false)
  useEffect(() => {
    let live = true
    void invoke<typeof rows>('list_recoverable_echoes', { root }).then(
      (rows) => {
        if (live) setRows(rows)
      },
      (reason) => {
        if (live) setError(appMessage(reason))
      },
    )
    return () => {
      live = false
    }
  }, [root])
  async function apply() {
    setBusy(true)
    setError('')
    try {
      const { json } = await invoke<{ json: string }>('read_recoverable_echo', {
        root,
        key: selection,
      })
      const document = decodeEcho(JSON.parse(json))
      if (await restore(document)) close()
      else {
        setApplied(true)
        setError('恢复内容仍在草稿中，重试会保存同一份内容。')
      }
    } catch (reason) {
      setError(appMessage(reason))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && close()}
      title="恢复回响副本"
      description="将副本复制到当前日记。恢复区原件仍可用于其他恢复操作。"
      footer={
        <Button disabled={busy || !selection} onClick={() => void apply()}>
          {applied ? '重试保存' : '恢复到这篇日记'}
        </Button>
      }
    >
      <div className="journal-form">
        <label>
          隔离副本
          <select
            value={selection}
            disabled={applied}
            onChange={(event) => setSelection(event.target.value)}
          >
            <option value="">选择日期与版本…</option>
            {rows.map((row) => (
              <option key={row.key} value={row.key}>
                {row.date} · {row.key.slice(11, 19)}
              </option>
            ))}
          </select>
        </label>
        {!rows.length && <p className="journal-muted">暂无可选的隔离副本。</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </Dialog>
  )
}
