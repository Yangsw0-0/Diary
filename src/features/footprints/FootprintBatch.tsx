import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import {
  newExperience,
  newFootprint,
  validExperienceDate,
  type Footprint,
} from '@/domain/Footprints'

interface Row {
  id: string
  name: string
  operation: string
  date: string
  experienced: boolean
}
export const titleKey = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase('zh-CN')
export function FootprintBatch({
  category,
  items,
  close,
  apply,
}: {
  category: string | null
  items: Footprint[]
  close: () => void
  apply: (rows: (values: Footprint[]) => Footprint[]) => Promise<boolean>
}) {
  const [lines, setLines] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const setRow = (row: Row) => setRows((p) => p.map((r) => (r.id === row.id ? row : r)))
  async function save() {
    if (busy) return
    const active = rows.filter((r) => r.operation !== 'skip')
    if (active.some((r) => !r.name.trim() || !validExperienceDate(r.date))) {
      setMessage('请修正空名称或无效日期')
      return
    }
    setBusy(true)
    try {
      const operations = active.map((row) => ({
        row,
        experience: row.experienced || row.date ? { ...newExperience(), date: row.date } : null,
        item: newFootprint(row.name, category),
      }))
      const ok = await apply((values) => {
        if (submitted) return values
        const next = [...values]
        for (const { row, experience, item } of operations) {
          if (row.operation === 'new')
            next.push(experience ? { ...item, phase: 'done', experiences: [experience] } : item)
          else if (experience) {
            const index = next.findIndex((candidate) => candidate.id === row.operation)
            const old = next[index]
            if (old)
              next[index] = {
                ...old,
                experiences: [...old.experiences, experience],
                updatedAt: new Date().toISOString(),
              }
          }
        }
        return next
      })
      setSubmitted(true)
      if (ok) close()
      else setMessage(`本次 ${active.length} 行仍在草稿中，重试只保存一次。`)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && close()}
      title="批量补录"
      description="逐行粘贴名称。重复名称会提示，可保留不同版本、补一次经历或跳过。"
      footer={
        rows.length === 0 ? (
          <Button
            disabled={!lines.trim()}
            onClick={() => {
              setRows(
                lines
                  .split(/\r?\n/)
                  .map((name) => name.trim())
                  .filter(Boolean)
                  .slice(0, 500)
                  .map((name) => ({
                    id: crypto.randomUUID(),
                    name,
                    operation: 'new',
                    date: '',
                    experienced: false,
                  })),
              )
            }}
          >
            预览
          </Button>
        ) : (
          <Button disabled={busy} onClick={() => void save()}>
            {submitted ? '重试保存' : '应用并保存'}
          </Button>
        )
      }
    >
      {!rows.length ? (
        <textarea
          rows={10}
          aria-label="每行一个名称"
          value={lines}
          onChange={(e) => setLines(e.target.value)}
        />
      ) : (
        <ol className="foot-batch">
          {rows.map((row, index) => {
            const matching = items.filter((item) => titleKey(item.name) === titleKey(row.name))
            const duplicated = rows.some(
              (other) => other !== row && titleKey(other.name) === titleKey(row.name),
            )
            return (
              <li key={row.id} className="journal-form">
                <div className="journal-tools">
                  <input
                    aria-label={`第 ${index + 1} 行名称`}
                    value={row.name}
                    disabled={submitted}
                    onChange={(e) => setRow({ ...row, name: e.target.value, operation: 'new' })}
                  />
                  <select
                    aria-label={`第 ${index + 1} 行处理方式`}
                    value={row.operation}
                    disabled={submitted}
                    onChange={(e) => {
                      const operation = e.target.value
                      setRow({
                        ...row,
                        operation,
                        experienced:
                          (operation !== 'new' && operation !== 'skip') || row.experienced,
                      })
                    }}
                  >
                    <option value="new">独立条目</option>
                    <option value="skip">跳过</option>
                    {matching.map((item) => (
                      <option key={item.id} value={item.id}>
                        补到 {item.name} · {item.id.slice(0, 6)}
                      </option>
                    ))}
                  </select>
                </div>
                {(matching.length > 0 || duplicated) && (
                  <span className="journal-muted">发现同名条目，请核对版本。</span>
                )}
                {row.operation !== 'skip' && (
                  <div className="journal-tools">
                    <label className="journal-check">
                      <input
                        type="checkbox"
                        checked={row.experienced || !!row.date}
                        disabled={
                          submitted ||
                          !!row.date ||
                          (row.operation !== 'new' && row.operation !== 'skip')
                        }
                        onChange={(e) => setRow({ ...row, experienced: e.target.checked })}
                      />
                      已体验，日期可留空
                    </label>
                    <input
                      aria-label={`第 ${index + 1} 行经历日期`}
                      placeholder="YYYY / YYYY-MM / YYYY-MM-DD"
                      value={row.date}
                      disabled={submitted}
                      onChange={(e) => setRow({ ...row, date: e.target.value.trim() })}
                    />
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      )}
      {message && <p role="alert">{message}</p>}
    </Dialog>
  )
}
