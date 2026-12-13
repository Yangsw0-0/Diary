import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Button } from '@/components/ui/button'
import { SettingsRow } from '@/shared/UiPatterns'

const labels = {
  entries: '日记正文',
  assets: '附件与封面',
  notes: '节点、词云与灵感',
  footprints: '足迹',
  echoes: '回响与对话',
  fonts: '导入字体',
  trash: '回收日记',
  backups: '备份与隔离副本',
  temporary: '临时文件',
}
interface Report {
  root: string
  groups: Partial<Record<keyof typeof labels, { files: number; bytes: number }>>
  skipped: number
  recovery: string[]
}

function format(bytes: number) {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let index = 0
  while (bytes >= 1024 && index < units.length - 1) {
    bytes /= 1024
    index++
  }
  return bytes.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + ' ' + units[index]
}

export function StorageReport({ root }: { root: string }) {
  const [report, setReport] = useState<Report>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  async function refresh() {
    setBusy(true)
    setFailed(false)
    setReport(undefined)
    try {
      const next = await invoke<Report>('storage_report')
      if (next.root !== root) throw Error('文件夹已变更')
      setReport(next)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <SettingsRow title="存储概览" description="按文件大小统计当前日记文件夹，不读取正文。">
        <Button variant="outline" disabled={busy} onClick={refresh}>
          {busy ? '正在统计…' : report ? '重新统计' : '统计用量'}
        </Button>
      </SettingsRow>
      {failed && <p role="alert">无法完成统计，请检查文件夹访问权限和文件数量后重试。</p>}
      {report && (
        <section className="storage-summary" aria-label="存储统计">
          <h3 role="status">
            已识别文件共{' '}
            {format(Object.values(report.groups).reduce((n, item) => n + item.bytes, 0))}
          </h3>
          <dl>
            {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => {
              const item = report.groups[key]
              return (
                item && (
                  <div key={key}>
                    <dt>{labels[key]}</dt>
                    <dd>
                      {item.files} 个文件 · {format(item.bytes)}
                    </dd>
                  </div>
                )
              )
            })}
          </dl>
          <p>按路径累计文件大小，实际磁盘占用可能不同。未包含系统缓存和本机偏好。</p>
          {report.skipped > 0 && (
            <p>已跳过 {report.skipped} 项链接、特殊文件或无法访问的项目，统计可能不完整。</p>
          )}
          {report.recovery.length > 0 && (
            <details>
              <summary>备份与临时文件路径（最多显示 20 项）</summary>
              <p>临时文件可能含未保存内容。请先退出应用并备份整个文件夹，再核对是否需要恢复。</p>
              <ul>
                {report.recovery.map((path) => (
                  <li key={path}>
                    <code>{path}</code>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
    </>
  )
}
