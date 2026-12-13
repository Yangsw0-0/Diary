import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ChartNoAxesColumnIncreasing, Ellipsis, Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { PageToolbar } from '@/shared/UiPatterns'
import { useJournal } from '@/shared/JournalContext'
import { useNavigation } from '@/shared/NavigationContext'
import {
  newExperience,
  newFootprint,
  phases,
  phaseNames,
  views,
  type Footprint,
  type Phase,
  type View,
} from '@/domain/Footprints'
import { FootprintBatch, titleKey } from './FootprintBatch'
import { categoryIcons, FootprintCategories } from './FootprintCategories'
import { FootprintDetail } from './FootprintDetail'
import { FootprintSphere } from './FootprintSphere'
import { FootprintReview, FootprintTable, Posters, Timeline } from './FootprintViews'

export function FootprintsPanel({ active = true }: { active?: boolean }) {
  const journal = useJournal()
  return journal ? <FootprintWorkspace active={active} /> : null
}
function FootprintWorkspace({ active }: { active: boolean }) {
  const journal = useJournal()!
  const navigation = useNavigation()
  const store = journal.sidecars.footprints()
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const { categories, items } = snapshot.value
  const [category, setCategory] = useState('')
  const [search, setSearch] = useState('')
  const [phase, setPhase] = useState('')
  const [favorites, setFavorites] = useState(false)
  const [experienced, setExperienced] = useState('')
  const [view, setView] = useState<View>(() => {
    const saved = localStorage.getItem('diary.footprints.view') ?? ''
    return Object.hasOwn(views, saved) ? (saved as View) : 'sphere'
  })
  const [modal, setModal] = useState<'new' | 'category' | 'batch' | 'bulk' | null>(null)
  const [name, setName] = useState('')
  const [unknown, setUnknown] = useState(false)
  const [newCategoryId, setNewCategoryId] = useState('')
  const [review, setReview] = useState(false)
  const [year, setYear] = useState('')
  const [selected, setSelected] = useState<{ id: string; experience: string | null } | null>(null)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [bulkCategory, setBulkCategory] = useState('keep')
  const [bulkPhase, setBulkPhase] = useState<Phase | ''>('')
  const [bulkError, setBulkError] = useState('')
  const [busy, setBusy] = useState(false)
  const [applied, setApplied] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const lastScroll = useRef(0)
  const browseFocus = useRef<HTMLElement | null>(null)
  const reviewFocus = useRef<HTMLButtonElement>(null)
  const external = navigation.view.moduleId === 'footprints' ? navigation.view.id : null
  useEffect(() => {
    if (active) void store.ensureLoaded()
    const refresh = () => {
      if (active) void store.load()
    }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [active, store])
  useEffect(() => {
    if (external) setSelected({ id: external, experience: null })
  }, [external])
  useEffect(() => {
    if (!selected && !review) reviewFocus.current?.focus({ preventScroll: true })
  }, [review])
  const filtered = useMemo(() => {
    const needle = titleKey(search)
    return items.filter(
      (item) =>
        (!category ||
          (category === 'unfiled' ? item.category === null : item.category === category)) &&
        (!phase || item.phase === phase) &&
        (!favorites || item.favorite) &&
        (!experienced || (experienced === 'yes') === !!item.experiences.length) &&
        (!needle || titleKey(item.name + ' ' + (item.source?.detail ?? '')).includes(needle)),
    )
  }, [items, category, phase, favorites, experienced, search])
  const item = selected ? items.find((i) => i.id === selected.id) : undefined
  const update = (id: string, fn: (item: Footprint) => Footprint) =>
    store.update((doc) => ({
      ...doc,
      items: doc.items.map((item) =>
        item.id === id ? { ...fn(item), updatedAt: new Date().toISOString() } : item,
      ),
    }))
  const open = (id: string, experience?: string) => {
    browseFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    setSelected({ id, experience: experience ?? null })
  }
  function closeDetail() {
    setSelected(null)
    requestAnimationFrame(() => browseFocus.current?.focus({ preventScroll: true }))
  }
  function selectCategory(next: string) {
    setCategory(next)
    const preferred = categories.find((candidate) => candidate.id === next)?.view
    if (preferred) setView(preferred)
  }
  function changeView(next: View) {
    setView(next)
    localStorage.setItem('diary.footprints.view', next)
  }
  function create() {
    if (!name.trim()) return
    const fresh = newFootprint(name, newCategoryId || null)
    if (unknown) {
      fresh.phase = 'done'
      fresh.experiences = [newExperience()]
    }
    store.update((d) => ({ ...d, items: [...d.items, fresh] }))
    setModal(null)
    open(fresh.id)
  }
  async function applyBulk() {
    if (busy) return
    setBusy(true)
    try {
      if (!applied) {
        const updatedAt = new Date().toISOString()
        store.update((d) => ({
          ...d,
          items: d.items.map((item) =>
            checked.has(item.id)
              ? {
                  ...item,
                  category: bulkCategory === 'keep' ? item.category : bulkCategory || null,
                  phase: bulkPhase || item.phase,
                  updatedAt,
                }
              : item,
          ),
        }))
        setApplied(true)
      }
      if (await store.flush()) {
        setModal(null)
        setChecked(new Set())
      } else setBulkError('批量修改保留在草稿。重试保存会提交同一批修改。')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="footprints-panel" aria-label="足迹">
      <div className="footprint-header" hidden={review}>
        <PageToolbar
          title="足迹"
          actions={
            <>
              <div className="foot-views" aria-label="浏览视图">
                {Object.entries(views).map(([id, label]) => (
                  <Button
                    key={id}
                    size="sm"
                    variant={view === id ? 'secondary' : 'ghost'}
                    aria-pressed={view === id}
                    onClick={() => changeView(id as View)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              <Button
                ref={reviewFocus}
                size="icon"
                variant="ghost"
                title="统计与年度回顾"
                aria-label="统计与年度回顾"
                onClick={() => {
                  lastScroll.current = viewport.current?.scrollTop ?? 0
                  setReview(true)
                }}
              >
                <ChartNoAxesColumnIncreasing />
              </Button>
              <Button
                size="sm"
                disabled={!snapshot.loaded}
                onClick={() => {
                  setName('')
                  setUnknown(false)
                  setNewCategoryId(category === 'unfiled' ? '' : category)
                  setModal('new')
                }}
              >
                <Plus />
                记录
              </Button>
            </>
          }
        />
        <div className="foot-filter">
          <div className="foot-category-strip" aria-label="足迹分类">
            <Button
              size="sm"
              variant={!category ? 'secondary' : 'ghost'}
              aria-pressed={!category}
              onClick={() => selectCategory('')}
            >
              全部
            </Button>
            {categories
              .filter((c) => !c.archived || category === c.id)
              .map((c) => {
                const Icon = categoryIcons[c.icon]
                return (
                  <Button
                    key={c.id}
                    ref={
                      category === c.id
                        ? (button) => {
                            if (active)
                              button?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                          }
                        : undefined
                    }
                    size="sm"
                    variant={category === c.id ? 'secondary' : 'ghost'}
                    aria-pressed={category === c.id}
                    onClick={() => selectCategory(c.id)}
                  >
                    <Icon />
                    {c.name}
                  </Button>
                )
              })}
            {items.some((i) => i.category === null) && (
              <Button
                size="sm"
                variant={category === 'unfiled' ? 'secondary' : 'ghost'}
                onClick={() => selectCategory('unfiled')}
              >
                未分类
              </Button>
            )}
          </div>
          <Button
            size="icon"
            variant="ghost"
            disabled={!snapshot.loaded}
            aria-label="管理分类"
            title="管理分类"
            onClick={() => setModal('category')}
          >
            <Ellipsis />
          </Button>
          <label className="foot-search">
            <Search aria-hidden="true" />
            <input
              type="search"
              aria-label="搜索足迹"
              placeholder="搜索"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <select aria-label="状态筛选" value={phase} onChange={(e) => setPhase(e.target.value)}>
            <option value="">全部状态</option>
            {phases.map((p) => (
              <option key={p} value={p}>
                {categories.find((c) => c.id === category)?.status[p] ?? phaseNames[p]}
              </option>
            ))}
          </select>
          <details className="foot-columns">
            <summary>筛选</summary>
            <label className="journal-check">
              <input
                type="checkbox"
                checked={favorites}
                onChange={(e) => setFavorites(e.target.checked)}
              />
              仅喜爱
            </label>
            <select
              aria-label="经历筛选"
              value={experienced}
              onChange={(e) => setExperienced(e.target.value)}
            >
              <option value="">全部条目</option>
              <option value="yes">有经历</option>
              <option value="no">无经历</option>
            </select>
          </details>
        </div>
      </div>
      {snapshot.error && (
        <div className="echo-notice" role="alert">
          {snapshot.error}
          <Button
            variant="outline"
            size="sm"
            onClick={() => void (snapshot.dirty ? store.flush() : store.load())}
          >
            重试
          </Button>
          {snapshot.dirty && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                if (window.confirm('放弃草稿并重读磁盘？')) void store.load(true)
              }}
            >
              重读磁盘
            </Button>
          )}
        </div>
      )}
      <div className="footprint-body">
        <div className="footprint-viewport" ref={viewport} hidden={review}>
          {!snapshot.loaded && (
            <p className="journal-muted">{snapshot.loading ? '正在读取足迹…' : '等待载入'}</p>
          )}
          {snapshot.loaded && (
            <>
              <div className="journal-tools foot-browse-actions">
                <Button size="sm" variant="outline" onClick={() => setModal('batch')}>
                  批量补录
                </Button>
                {view === 'table' && checked.size > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setBulkPhase('')
                      setBulkCategory('keep')
                      setBulkError('')
                      setApplied(false)
                      setModal('bulk')
                    }}
                  >
                    批量修改 {checked.size} 项
                  </Button>
                )}
                <span className="journal-muted">
                  {filtered.length === 0 ? '没有符合条件的足迹' : `${filtered.length} 项`}
                </span>
                {snapshot.dirty && (
                  <Button size="sm" variant="ghost" onClick={() => void store.flush()}>
                    {snapshot.saving ? '保存中' : '保存足迹'}
                  </Button>
                )}
              </div>
              {view === 'sphere' && (
                <FootprintSphere
                  root={journal.root}
                  items={filtered}
                  categories={categories}
                  onOpen={open}
                  active={active && !review}
                />
              )}
              {view === 'posters' && (
                <Posters
                  root={journal.root}
                  items={filtered}
                  categories={categories}
                  onOpen={open}
                />
              )}
              {view === 'timeline' && <Timeline items={filtered} onOpen={open} />}
              {view === 'table' && (
                <FootprintTable
                  items={filtered}
                  categories={categories}
                  onOpen={open}
                  onUpdate={update}
                  selected={checked}
                  onSelect={setChecked}
                />
              )}
            </>
          )}
        </div>
        {review && (
          <FootprintReview
            items={items}
            categories={categories}
            year={year}
            setYear={setYear}
            onOpen={open}
            close={() => {
              setReview(false)
              requestAnimationFrame(() => {
                if (viewport.current) viewport.current.scrollTop = lastScroll.current
              })
            }}
          />
        )}
        {item && (
          <FootprintDetail
            key={item.id}
            item={item}
            categories={categories}
            detailExperience={selected?.experience ?? null}
            saving={snapshot.saving}
            onChange={(fn) => update(item.id, fn)}
            close={closeDetail}
            save={store.flush}
            remove={() => {
              store.update((doc) => ({
                ...doc,
                items: doc.items.filter((candidate) => candidate.id !== item.id),
              }))
              closeDetail()
              void store.flush()
            }}
          />
        )}
      </div>
      {modal === 'new' && (
        <Dialog
          open
          onOpenChange={(open) => !open && setModal(null)}
          title="记录足迹"
          description="填写名称即可保存。"
          footer={
            <Button disabled={!name.trim()} onClick={create}>
              记录
            </Button>
          }
        >
          <form
            className="journal-form"
            onSubmit={(e) => {
              e.preventDefault()
              create()
            }}
          >
            <label>
              名称
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={200}
                autoFocus
              />
            </label>
            <label>
              分类
              <select value={newCategoryId} onChange={(e) => setNewCategoryId(e.target.value)}>
                <option value="">未分类</option>
                {categories
                  .filter((c) => !c.archived)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="journal-check">
              <input
                type="checkbox"
                checked={unknown}
                onChange={(e) => setUnknown(e.target.checked)}
              />
              已体验，时间未知
            </label>
          </form>
        </Dialog>
      )}
      {modal === 'category' && (
        <FootprintCategories
          categories={categories}
          items={items}
          close={() => setModal(null)}
          onChange={(fn) => store.update((d) => ({ ...d, categories: fn(d.categories) }))}
        />
      )}
      {modal === 'batch' && (
        <FootprintBatch
          category={category && category !== 'unfiled' ? category : null}
          items={items}
          close={() => setModal(null)}
          apply={async (fn) => {
            store.update((d) => {
              const next = fn(d.items)
              return next === d.items ? d : { ...d, items: next }
            })
            return store.flush()
          }}
        />
      )}
      {modal === 'bulk' && (
        <Dialog
          open
          onOpenChange={(open) => !open && !busy && setModal(null)}
          title="批量修改"
          description={`将更新选中的 ${checked.size} 项。经历日期和旧字段值会保留。`}
          footer={
            <Button
              disabled={busy || (!bulkPhase && bulkCategory === 'keep')}
              onClick={() => void applyBulk()}
            >
              {applied ? '重试保存' : '应用批量修改'}
            </Button>
          }
        >
          <div className="journal-form">
            <label>
              分类
              <select
                value={bulkCategory}
                disabled={applied}
                onChange={(e) => setBulkCategory(e.target.value)}
              >
                <option value="keep">保持原值</option>
                <option value="">未分类</option>
                {categories
                  .filter((c) => !c.archived)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              状态
              <select
                value={bulkPhase}
                disabled={applied}
                onChange={(e) => setBulkPhase(e.target.value as Phase | '')}
              >
                <option value="">保持原值</option>
                {phases.map((phase) => (
                  <option key={phase} value={phase}>
                    {phaseNames[phase]}
                  </option>
                ))}
              </select>
            </label>
            {bulkError && <p role="alert">{bulkError}</p>}
          </div>
        </Dialog>
      )}
    </section>
  )
}
