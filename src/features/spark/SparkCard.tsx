import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { ContextMenu, DropdownMenu } from 'radix-ui'
import { Ellipsis } from 'lucide-react'
import type { SparkNote } from '@/domain/Spark'
import { readableInk } from '@/application/NodePalette'
export function summaryLines(height: number, lineHeight: number): number {
  return Math.max(0, Math.floor(height / Math.max(1, lineHeight)))
}
function Summary({ body }: { body: string }) {
  const ref = useRef<HTMLParagraphElement>(null),
    [lines, setLines] = useState(3)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () =>
      setLines(
        summaryLines(element.clientHeight, parseFloat(getComputedStyle(element).lineHeight) || 24),
      )
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(element)
    measure()
    document.fonts?.addEventListener('loadingdone', measure)
    return () => {
      observer?.disconnect()
      document.fonts?.removeEventListener('loadingdone', measure)
    }
  }, [])
  return (
    <p ref={ref} className="spark-summary">
      <span
        style={{ WebkitLineClamp: Math.max(1, lines), visibility: lines ? 'visible' : 'hidden' }}
      >
        {body}
      </span>
    </p>
  )
}
export function SparkCard({
  note,
  colors,
  onOpen,
  onColor,
  onDelete,
  disabled,
}: {
  note: SparkNote
  colors: readonly string[]
  onOpen: () => void
  onColor: (slot: number) => void
  onDelete: () => void
  disabled: boolean
}) {
  const filled = note.properties.filter((p) => p.value.trim())
  const bg = colors[note.colorSlot]!,
    ink = readableInk('#242424', bg)
  const menuItem = (
    <ContextMenu.Item disabled={disabled} className="ui-menu-item" onSelect={onDelete}>
      删除灵感…
    </ContextMenu.Item>
  )
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>
        <div
          className="spark-card-container"
          style={{ '--spark-bg': bg, '--spark-ink': ink } as CSSProperties}
        >
          <button
            className="spark-card"
            onClick={onOpen}
            aria-label={`打开灵感 ${note.title || '未命名灵感'}`}
          >
            <h2>{note.title || '未命名灵感'}</h2>
            <dl>
              {filled.slice(0, 3).map((p) => (
                <div key={p.id} title={`${p.name}：${p.value}`}>
                  <dt>{p.name}</dt>
                  <dd>{p.value}</dd>
                </div>
              ))}
              {filled.length > 3 && (
                <div className="spark-more-properties" title="打开便签查看全部属性">
                  +{filled.length - 3} 项 · 打开查看
                </div>
              )}
            </dl>
            <Summary body={note.body} />
          </button>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                className="spark-card-more"
                aria-label={`灵感操作 ${note.title || '未命名灵感'}`}
              >
                <Ellipsis size={18} />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="ui-context-menu" align="end">
                <DropdownMenu.Group>
                  <DropdownMenu.Item
                    className="ui-menu-item"
                    disabled={disabled}
                    onSelect={onDelete}
                  >
                    删除灵感…
                  </DropdownMenu.Item>
                </DropdownMenu.Group>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          <div
            className="spark-card-colors"
            role="group"
            aria-label={`便签背景 ${note.title || '未命名灵感'}`}
          >
            {colors.map((c, i) => (
              <button
                key={i}
                aria-label={`便签背景 ${i + 1}`}
                aria-pressed={note.colorSlot === i}
                style={{ background: c }}
                onClick={() => onColor(i)}
              />
            ))}
          </div>
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className="ui-context-menu">
          <ContextMenu.Group>{menuItem}</ContextMenu.Group>
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}
