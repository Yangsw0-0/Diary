import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { SphereRenderer, type SphereLabel } from '@/features/wordcloud/SphereRenderer'
import type { Category, Footprint } from '@/domain/Footprints'
import { readImage } from '@/infrastructure/FootprintImages'

type Mode = 'text' | 'cover' | 'mixed'
const SIZE = 72
export function FootprintSphere({
  root,
  items,
  categories,
  onOpen,
  active,
}: {
  root: string
  items: Footprint[]
  categories: Category[]
  onOpen: (id: string) => void
  active: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<SphereRenderer<SphereLabel> | null>(null)
  const open = useRef(onOpen)
  open.current = onOpen
  const [mode, setMode] = useState<Mode>('text')
  const [size, setSize] = useState('uniform')
  const [color, setColor] = useState('category')
  const [focus, setFocus] = useState('')
  const [batch, setBatch] = useState(0)
  const [hover, setHover] = useState('')
  const [error, setError] = useState('')
  const [images, setImages] = useState<Map<string, HTMLImageElement>>(new Map())
  const maxBatch = Math.max(0, Math.ceil(items.length / SIZE) - 1)
  const current = Math.min(batch, maxBatch)
  const visible = useMemo(() => items.slice(current * SIZE, (current + 1) * SIZE), [current, items])
  useEffect(() => {
    if (!active || !canvas.current) return
    try {
      const instance = new SphereRenderer<SphereLabel>(
        canvas.current,
        (word) => open.current(word.id),
        (word) => setHover(word?.id ?? ''),
      )
      instance.setPreferences({
        showTags: false,
        autoRotate: false,
        lineMode: 'grid',
        panelCollapsed: false,
      })
      instance.setActive(true)
      renderer.current = instance
      return () => {
        instance.destroy()
        renderer.current = null
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法绘制星球')
    }
  }, [active])
  useEffect(() => {
    setImages(new Map())
    if (mode === 'text' || !active) return
    const urls = new Set<string>()
    let valid = true
    const queue = visible.filter((item) => item.cover)
    const load = async () => {
      for (let item = queue.shift(); valid && item; item = queue.shift()) {
        try {
          const url = await readImage(root, item.cover)
          if (!valid) {
            URL.revokeObjectURL(url)
            return
          }
          urls.add(url)
          const image = new Image()
          image.src = url
          await image.decode()
          if (valid) {
            const id = item.id
            setImages((previous) => new Map(previous).set(id, image))
          }
        } catch {
          /* fallback to title */
        }
      }
    }
    void Promise.all(Array.from({ length: 4 }, load))
    return () => {
      valid = false
      for (const url of urls) URL.revokeObjectURL(url)
    }
  }, [visible, root, mode, active])
  useEffect(() => {
    renderer.current?.setWords(
      visible.map((item): SphereLabel => {
        const category = categories.find((c) => c.id === item.category)
        const year = item.experiences.find((e) => e.date)?.date.slice(0, 4)
        const shade =
          color === 'custom'
            ? item.color
            : color === 'category'
              ? category?.color
              : color === 'year' && year
                ? `hsl(${(Number(year) * 41) % 360} 36% 47%)`
                : color === 'rating' && item.rating !== null
                  ? `hsl(${item.rating * 14} 33% 45%)`
                  : ''
        const scale =
          size === 'rating'
            ? 0.82 + (item.rating ?? 0) / 22
            : size === 'favorite'
              ? item.favorite
                ? 1.25
                : 0.9
              : size === 'count'
                ? 0.85 + Math.min(0.5, Math.log2(1 + item.experiences.length) / 8)
                : 1
        const image = mode === 'text' ? undefined : images.get(item.id)
        return {
          id: item.id,
          text: item.name,
          level: 2,
          scale,
          ...(shade ? { color: shade } : {}),
          ...(image ? { image, imageOnly: mode === 'cover' } : {}),
        }
      }),
    )
    if (focus) renderer.current?.focus(focus)
  }, [visible, categories, images, mode, color, size, active, focus])
  const selected = items.find((item) => item.id === hover)
  return (
    <div className="foot-sphere">
      <div className="journal-tools">
        <select
          aria-label="星球显示"
          value={mode}
          onChange={(e) => setMode(e.target.value as Mode)}
        >
          <option value="text">文字球</option>
          <option value="cover">封面球</option>
          <option value="mixed">图文混合球</option>
        </select>
        <select aria-label="球面大小映射" value={size} onChange={(e) => setSize(e.target.value)}>
          <option value="uniform">统一大小</option>
          <option value="rating">按评分大小</option>
          <option value="favorite">按喜爱大小</option>
          <option value="count">按经历次数大小</option>
        </select>
        <select aria-label="球面颜色映射" value={color} onChange={(e) => setColor(e.target.value)}>
          <option value="category">按分类着色</option>
          <option value="rating">按评分着色</option>
          <option value="year">按年份着色</option>
          <option value="custom">使用自定义颜色</option>
        </select>
        <Button
          variant="outline"
          size="sm"
          disabled={!items.length}
          onClick={() => onOpen(items[Math.floor(Math.random() * items.length)]!.id)}
        >
          随机回顾
        </Button>
        <select
          aria-label="旋转定位对象"
          value={focus}
          onChange={(e) => {
            const id = e.target.value
            const index = items.findIndex((v) => v.id === id)
            if (index >= 0) {
              setBatch(Math.floor(index / SIZE))
              setFocus(id)
            }
          }}
        >
          <option value="">旋转定位…</option>
          {items.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
        {items.length > SIZE && (
          <>
            <Button
              size="sm"
              variant="ghost"
              disabled={!current}
              onClick={() => {
                setFocus('')
                setBatch(current - 1)
              }}
            >
              上一组
            </Button>
            <span>
              {current + 1}/{maxBatch + 1}
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={current === maxBatch}
              onClick={() => {
                setFocus('')
                setBatch(current + 1)
              }}
            >
              下一组
            </Button>
          </>
        )}
      </div>
      <canvas
        className="cloud-canvas"
        ref={canvas}
        tabIndex={0}
        aria-label="足迹星球。拖动或使用方向键旋转，回车打开正面的对象。"
      />
      <p className="journal-muted" aria-live="polite">
        {error ||
          (selected
            ? `${selected.name} · ${selected.experiences.length} 次经历${selected.rating === null ? '' : ` · ${selected.rating} 分`}`
            : '拖动或双指滑动旋转 · 也可用方向键')}
      </p>
    </div>
  )
}
