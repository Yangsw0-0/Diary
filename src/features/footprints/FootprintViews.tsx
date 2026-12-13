import { useMemo, useState, type CSSProperties } from 'react'
import { Button } from '@/components/ui/button'
import { footprintStatistics, visitsOf, type Visit } from '@/application/FootprintStatistics'
import { phases, phaseNames, type Category, type Footprint, type Phase } from '@/domain/Footprints'
import { Cover } from './Cover'

export const statusName = (item: Footprint, categories: Category[]) =>
  categories.find((c) => c.id === item.category)?.status[item.phase] ?? phaseNames[item.phase]
const pageSize = 72
function pager(total: number, requested: number) {
  const max = Math.max(0, Math.ceil(total / pageSize) - 1)
  const page = Math.min(requested, max)
  return { max, page }
}
function PageButtons({
  total,
  page,
  max,
  setPage,
}: {
  total: number
  page: number
  max: number
  setPage: (page: number) => void
}) {
  if (!max) return null
  return (
    <div className="journal-tools foot-pages">
      <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>
        上一页
      </Button>
      <span>
        {page + 1} / {max + 1} · {total} 个条目
      </span>
      <Button size="sm" variant="outline" disabled={page === max} onClick={() => setPage(page + 1)}>
        下一页
      </Button>
    </div>
  )
}
export function Posters({
  root,
  items,
  categories,
  onOpen,
}: {
  root: string
  items: Footprint[]
  categories: Category[]
  onOpen: (id: string) => void
}) {
  const [size, setSize] = useState(132)
  const [requested, setPage] = useState(0)
  const { max, page } = pager(items.length, requested)
  return (
    <>
      <div className="journal-tools">
        <label className="journal-check">
          海报尺寸
          <input
            type="range"
            aria-label="海报尺寸"
            min={84}
            max={228}
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
          />
        </label>
      </div>
      <div className="foot-posters" style={{ '--poster-width': `${size}px` } as CSSProperties}>
        {items.slice(page * pageSize, (page + 1) * pageSize).map((item) => (
          <button
            type="button"
            key={item.id}
            className="foot-poster"
            onClick={() => onOpen(item.id)}
          >
            <Cover root={root} name={item.name} reference={item.cover} />
            <strong title={item.name}>{item.name}</strong>
            <span>{statusName(item, categories)}</span>
            {item.rating !== null && <span className="foot-poster-rating">★ {item.rating}</span>}
          </button>
        ))}
      </div>
      <PageButtons total={items.length} page={page} max={max} setPage={setPage} />
    </>
  )
}

const columns = {
  category: '分类',
  phase: '状态',
  rating: '评分',
  favorite: '喜爱',
  count: '次数',
} as const
type Column = keyof typeof columns
export function FootprintTable({
  items,
  categories,
  onOpen,
  onUpdate,
  selected,
  onSelect,
}: {
  items: Footprint[]
  categories: Category[]
  onOpen: (id: string) => void
  onUpdate: (id: string, update: (item: Footprint) => Footprint) => void
  selected: Set<string>
  onSelect: (selected: Set<string>) => void
}) {
  const [sort, setSort] = useState('updated')
  const [requested, setPage] = useState(0)
  const [shown, setShown] = useState<Column[]>(['category', 'phase', 'rating', 'favorite', 'count'])
  const { max, page } = pager(items.length, requested)
  const sorted = useMemo(
    () =>
      [...items].sort((a, b) =>
        sort === 'name'
          ? a.name.localeCompare(b.name, 'zh-CN')
          : sort === 'rating'
            ? (b.rating ?? -1) - (a.rating ?? -1)
            : sort === 'count'
              ? b.experiences.length - a.experiences.length
              : b.updatedAt.localeCompare(a.updatedAt),
      ),
    [items, sort],
  )
  const slice = sorted.slice(page * pageSize, (page + 1) * pageSize)
  function check(ids: string[], checked: boolean) {
    const next = new Set(selected)
    for (const id of ids)
      if (checked) next.add(id)
      else next.delete(id)
    onSelect(next)
  }
  return (
    <>
      <div className="journal-tools">
        <select aria-label="列表排序" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="updated">最近修改</option>
          <option value="name">按名称</option>
          <option value="rating">按评分</option>
          <option value="count">按经历次数</option>
        </select>
        <details className="foot-columns">
          <summary>显示列</summary>
          {Object.entries(columns).map(([key, label]) => (
            <label key={key} className="journal-check">
              <input
                type="checkbox"
                checked={shown.includes(key as Column)}
                onChange={(e) =>
                  setShown(
                    e.target.checked ? [...shown, key as Column] : shown.filter((id) => id !== key),
                  )
                }
              />
              {label}
            </label>
          ))}
        </details>
        {selected.size > 0 && <span>{selected.size} 项已选</span>}
      </div>
      <div className="foot-table-scroll">
        <table className="foot-table">
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  aria-label="选择本页"
                  checked={!!slice.length && slice.every((i) => selected.has(i.id))}
                  onChange={(e) =>
                    check(
                      slice.map((i) => i.id),
                      e.target.checked,
                    )
                  }
                />
              </th>
              <th>名称</th>
              {Object.entries(columns)
                .filter(([id]) => shown.includes(id as Column))
                .map(([id, label]) => (
                  <th key={id}>{label}</th>
                ))}
            </tr>
          </thead>
          <tbody>
            {slice.map((item) => (
              <tr key={item.id}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`选择 ${item.name}`}
                    checked={selected.has(item.id)}
                    onChange={(e) => check([item.id], e.target.checked)}
                  />
                </td>
                <td>
                  <button type="button" className="journal-link" onClick={() => onOpen(item.id)}>
                    {item.name}
                  </button>
                </td>
                {shown.includes('category') && (
                  <td>
                    <select
                      aria-label={`${item.name} 的分类`}
                      value={item.category ?? ''}
                      onChange={(e) => {
                        const category = e.target.value || null
                        onUpdate(item.id, (old) => ({ ...old, category }))
                      }}
                    >
                      <option value="">未分类</option>
                      {categories
                        .filter((c) => !c.archived || c.id === item.category)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                  </td>
                )}
                {shown.includes('phase') && (
                  <td>
                    <select
                      aria-label={`${item.name} 的状态`}
                      value={item.phase}
                      onChange={(e) => {
                        const phase = e.target.value as Phase
                        onUpdate(item.id, (old) => ({ ...old, phase }))
                      }}
                    >
                      {phases.map((phase) => (
                        <option key={phase} value={phase}>
                          {categories.find((c) => c.id === item.category)?.status[phase] ??
                            phaseNames[phase]}
                        </option>
                      ))}
                    </select>
                  </td>
                )}
                {shown.includes('rating') && (
                  <td>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      step={0.5}
                      aria-label={`${item.name} 的个人评分`}
                      value={item.rating ?? ''}
                      onChange={(e) => {
                        const rating =
                          e.target.value === ''
                            ? null
                            : Math.min(10, Math.max(0, Number(e.target.value)))
                        onUpdate(item.id, (old) => ({ ...old, rating }))
                      }}
                    />
                  </td>
                )}
                {shown.includes('favorite') && (
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`喜爱 ${item.name}`}
                      checked={item.favorite}
                      onChange={(e) => {
                        const favorite = e.target.checked
                        onUpdate(item.id, (old) => ({ ...old, favorite }))
                      }}
                    />
                  </td>
                )}
                {shown.includes('count') && <td>{item.experiences.length}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <PageButtons total={items.length} page={page} max={max} setPage={setPage} />
    </>
  )
}
export function Timeline({
  items,
  onOpen,
  display,
}: {
  items: Footprint[]
  onOpen: (id: string, experience: string) => void
  display?: Visit[] | undefined
}) {
  const groups = new Map<string, Map<string, Visit[]>>()
  const all = [...(display ?? visitsOf(items))].sort((a, b) =>
    b.experience.date.localeCompare(a.experience.date),
  )
  for (const visit of all) {
    const date = visit.experience.date
    const year = date.slice(0, 4) || '日期未知'
    const month = date.length >= 7 ? date.slice(5, 7) + ' 月' : date ? '仅年份' : '日期未知'
    const months = groups.get(year) ?? new Map<string, Visit[]>()
    const bucket = months.get(month) ?? []
    bucket.push(visit)
    months.set(month, bucket)
    groups.set(year, months)
  }
  const [requested, setPage] = useState(0)
  const { max, page } = pager(groups.size, requested)
  return (
    <div className="foot-timeline">
      {all.length === 0 && <p className="journal-muted">没有实际发生的经历。</p>}
      {[...groups].slice(page * pageSize, (page + 1) * pageSize).map(([year, months], index) => (
        <details key={year} open={(page === 0 && index === 0) || display !== undefined}>
          <summary>
            {year}{' '}
            <span>{[...months.values()].reduce((sum, rows) => sum + rows.length, 0)} 次</span>
          </summary>
          {[...months].map(([month, rows]) => (
            <details key={month} open={display !== undefined || rows.length < 25}>
              <summary>
                {month} <span>{rows.length} 次</span>
              </summary>
              <VisitRows rows={rows} onOpen={onOpen} />
            </details>
          ))}
        </details>
      ))}
      <PageButtons total={groups.size} page={page} max={max} setPage={setPage} />
    </div>
  )
}
function VisitRows({
  rows,
  onOpen,
}: {
  rows: Visit[]
  onOpen: (id: string, experience: string) => void
}) {
  const [count, setCount] = useState(pageSize)
  return (
    <ul className="foot-visit-rows">
      {rows.slice(0, count).map(({ item, experience }) => (
        <li key={experience.id}>
          <button
            type="button"
            className="journal-link"
            onClick={() => onOpen(item.id, experience.id)}
          >
            {item.name}
          </button>
          <span>{experience.date || '日期未知'}</span>
        </li>
      ))}
      {rows.length > count && (
        <li>
          <Button size="sm" variant="ghost" onClick={() => setCount(count + pageSize)}>
            显示更多
          </Button>
        </li>
      )}
    </ul>
  )
}

export function FootprintReview({
  items,
  categories,
  year,
  setYear,
  onOpen,
  close,
}: {
  items: Footprint[]
  categories: Category[]
  year: string
  setYear: (value: string) => void
  onOpen: (id: string, experience?: string) => void
  close: () => void
}) {
  const years = [
    ...new Set(
      visitsOf(items)
        .map(({ experience }) => experience.date.slice(0, 4))
        .filter(Boolean),
    ),
  ]
    .sort()
    .reverse()
  const stats = useMemo(() => footprintStatistics(items, year), [items, year])
  const [selection, setSelection] = useState('')
  const [details, setDetails] = useState<{
    key: string
    rows: Visit[]
    objects?: Footprint[]
  } | null>(null)
  const charts = [
    {
      name: '分类分布',
      entries: [...stats.categories].map(
        ([key, rows]) => [categories.find((c) => c.id === key)?.name ?? '未分类', rows] as const,
      ),
    },
    {
      name: '月度趋势',
      entries: [...stats.months]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, rows]) => [/^\d/.test(key) ? Number(key) + ' 月' : key, rows] as const),
    },
  ]
  return (
    <section className="foot-review journal-form">
      <div className="journal-tools">
        <Button size="sm" variant="ghost" onClick={close}>
          返回足迹
        </Button>
        <h2>统计与年度回顾</h2>
        <select
          aria-label="回顾年份"
          value={year}
          onChange={(e) => {
            setYear(e.target.value)
            setDetails(null)
            setSelection('')
          }}
        >
          <option value="">全部年份</option>
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
      </div>
      <div className="foot-stat-grid">
        {[
          { label: '实际经历', rows: stats.visits },
          { label: '已体验对象', rows: stats.visits, objects: stats.objects },
          { label: '首次体验对象', rows: stats.firstVisits, objects: stats.firstObjects },
          { label: '重温次数', rows: stats.revisits },
          { label: '去过的地点', rows: [], objects: stats.places },
        ].map(({ label, rows, objects }) => (
          <button
            key={label}
            type="button"
            className="foot-stat"
            aria-pressed={selection === label}
            onClick={() => {
              setSelection(label)
              setDetails({ key: label, rows, ...(objects ? { objects } : {}) })
            }}
          >
            <strong>{objects?.length ?? rows.length}</strong>
            {label}
          </button>
        ))}
      </div>
      {stats.cities.length > 0 && (
        <details className="foot-review-detail">
          <summary>{stats.cities.length} 个已确认城市</summary>
          <ul>
            {stats.cities.map((city) => (
              <li key={city.id}>{city.name}</li>
            ))}
          </ul>
        </details>
      )}
      <p className="journal-muted">
        首次指已记录的最早已知时间。日期未知或精度相同的记录可能无法判定顺序。仅计划的条目不计入经历。
      </p>
      {details && (
        <section className="foot-review-detail">
          <div className="journal-tools">
            <h3>{details.key}</h3>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setDetails(null)
                setSelection('')
              }}
            >
              收起
            </Button>
          </div>
          {details.objects ? (
            <ul className="foot-visit-rows">
              {details.objects.map((item) => (
                <li key={item.id}>
                  <button type="button" className="journal-link" onClick={() => onOpen(item.id)}>
                    {item.name}
                  </button>
                </li>
              ))}
              {details.objects.length === 0 && <li>没有符合条件的对象。</li>}
            </ul>
          ) : (
            <Timeline key={details.key} items={[]} display={details.rows} onOpen={onOpen} />
          )}
        </section>
      )}
      <div className="foot-review-charts">
        {charts.map(({ name, entries }) => (
          <section key={name}>
            <h3>{name}</h3>
            {!entries.length && <p className="journal-muted">暂无经历</p>}
            {entries.map(([label, rows]) => (
              <button
                type="button"
                className="foot-chart-row"
                key={label}
                onClick={() => {
                  setSelection('')
                  setDetails({ key: `${name} · ${label}`, rows })
                }}
              >
                <span>{label}</span>
                <meter
                  min={0}
                  max={Math.max(1, ...entries.map((entry) => entry[1].length))}
                  value={rows.length}
                />
                <span>{rows.length}</span>
              </button>
            ))}
          </section>
        ))}
      </div>
      <section>
        <h3>个人高分</h3>
        {stats.top.length === 0 && <p className="journal-muted">暂无评分记录</p>}
        <ul className="foot-visit-rows">
          {stats.top.map((item) => (
            <li key={item.id}>
              <button type="button" className="journal-link" onClick={() => onOpen(item.id)}>
                {item.name}
              </button>
              <span>{item.rating} 分</span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3>{year ? `${year} 年的回忆` : '历年回忆'}</h3>
        <Timeline items={[]} display={stats.visits} onOpen={onOpen} />
      </section>
    </section>
  )
}
