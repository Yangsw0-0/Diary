import { FootprintBacklinks } from '@/features/footprints/FootprintBacklinks'
import { Alert } from '@/components/ui/alert'
import { PageToolbar } from '@/shared/UiPatterns'
import { NativeSelect } from '@/components/ui/form-controls'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Plus, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SaveIndicator } from '@/shared/SaveIndicator'
import { useNavigation } from '@/shared/NavigationContext'
import type { SparkSession } from '@/application/SparkSession'
import { SparkCard } from './SparkCard'
import { SparkPropertyInput } from './SparkPropertyInput'
import { SparkPalette } from '@/application/SparkPalette'
import './spark.css'

export function SparkPanel({
  session,
  active = true,
  palette,
}: {
  session: SparkSession
  palette?: SparkPalette
  active?: boolean
}) {
  const [fallbackPalette] = useState(() => palette ?? new SparkPalette(window.localStorage))
  const colors = useSyncExternalStore(
    (palette ?? fallbackPalette).subscribe,
    (palette ?? fallbackPalette).getSnapshot,
  )
  const [deleting, setDeleting] = useState(false),
    [saving, setSaving] = useState(false)
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot),
    navigation = useNavigation()
  const [notice, setNotice] = useState<string | null>(null),
    [property, setProperty] = useState('')
  const creating = useRef(false)
  useEffect(() => {
    if (active) void session.ensureLoaded()
  }, [active, session])
  const id = navigation.view.moduleId === 'spark' ? navigation.view.id : null
  const note = snapshot.document.notes.find((n) => n.id === id)
  useEffect(() => {
    setNotice(null)
    setProperty('')
  }, [id])
  useEffect(() => {
    if (!active) return
    const save = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === 's' &&
        !event.isComposing
      ) {
        event.preventDefault()
        void session.flush()
      }
    }
    window.addEventListener('keydown', save)
    return () => window.removeEventListener('keydown', save)
  }, [active, session])
  const restoreScroll = navigation.restoreScroll
  useEffect(() => {
    if (active && snapshot.loaded) restoreScroll()
  }, [active, id, snapshot.loaded, restoreScroll])
  const ready = snapshot.loaded && !snapshot.loading && !snapshot.blocked
  const run = (operation: () => void) => {
    try {
      operation()
      setNotice(null)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '灵感操作失败')
    }
  }
  const state = snapshot.error
    ? 'error'
    : snapshot.saving
      ? 'saving'
      : snapshot.dirty
        ? 'dirty'
        : 'saved'
  if (!active && !snapshot.loaded) return null
  return (
    <section
      ref={(element) => navigation.registerSparkViewport?.(element)}
      onScroll={(event) => navigation.onSparkScroll?.(event.currentTarget.scrollTop)}
      className="spark-panel"
      aria-label="灵感便签"
      onCompositionStartCapture={() => session.setComposing(true)}
      onCompositionEndCapture={() => session.setComposing(false)}
    >
      <PageToolbar
        title={id ? undefined : '灵感'}
        actions={
          <>
            {' '}
            <SaveIndicator
              state={state}
              label="保存灵感"
              title={snapshot.error ?? (snapshot.dirty ? '尚未保存，点击重试' : '灵感已保存')}
              onSave={() => void session.flush()}
            />
            {note && (
              <FootprintBacklinks
                key={note.id}
                active={active}
                target={{ type: 'spark', target: note.id, label: note.title || '无标题灵感' }}
              />
            )}
            {id ? (
              <Button
                disabled={saving || !ready}
                onClick={() => {
                  if (saving) return
                  setSaving(true)
                  void session
                    .flush()
                    .then(async (ok) => {
                      if (ok) await navigation.openSpark(null)
                    })
                    .finally(() => setSaving(false))
                }}
              >
                保存
              </Button>
            ) : (
              <Button
                disabled={!ready}
                onClick={() => {
                  if (creating.current) return
                  creating.current = true
                  try {
                    const next = session.add()
                    void navigation.openSpark(next).finally(() => {
                      creating.current = false
                    })
                  } catch (e) {
                    creating.current = false
                    setNotice(e instanceof Error ? e.message : '新建失败')
                  }
                }}
              >
                <Plus />
                新建灵感
              </Button>
            )}
          </>
        }
      />
      {(snapshot.error || notice) && (
        <Alert variant="error" className="spark-error">
          <p>{notice ?? snapshot.error}</p>
          {snapshot.error && (
            <div className="spark-actions">
              <Button
                variant="outline"
                disabled={snapshot.saving}
                onClick={() => {
                  if (!snapshot.dirty || window.confirm('重新读取会放弃当前灵感草稿，确定继续？'))
                    void session.reload().catch((e) => setNotice(String(e)))
                }}
              >
                重新读取灵感
              </Button>
              {!snapshot.blocked && snapshot.dirty && (
                <Button
                  variant="outline"
                  onClick={() => {
                    if (window.confirm('用当前灵感草稿覆盖外部文件？')) void session.flush(true)
                  }}
                >
                  覆盖保存灵感
                </Button>
              )}
            </div>
          )}
        </Alert>
      )}
      {snapshot.loading && <p role="status">正在读取灵感…</p>}
      {id && !note && ready ? (
        <div className="spark-empty">
          <p>这条灵感已被删除或不存在。</p>
          <Button onClick={() => void navigation.openSpark(null)}>返回灵感列表</Button>
        </div>
      ) : note ? (
        <div className="spark-detail" key={note.id}>
          <div className="spark-paper">
            <label className="sr-only" htmlFor="spark-title">
              灵感标题
            </label>
            <textarea
              id="spark-title"
              className="spark-title"
              rows={2}
              maxLength={200}
              disabled={!ready}
              value={note.title}
              placeholder="给这个想法一个标题…"
              onChange={(e) => run(() => session.edit(note.id, { title: e.target.value }))}
            />
            <label className="sr-only" htmlFor="spark-body">
              灵感正文
            </label>
            <textarea
              id="spark-body"
              className="spark-body"
              value={note.body}
              maxLength={200000}
              disabled={!ready}
              placeholder="继续记录这个想法……"
              onChange={(e) => run(() => session.edit(note.id, { body: e.target.value }))}
            />
          </div>
          <aside className="spark-properties" aria-label="灵感属性">
            <div className="spark-property-heading">
              <h2>当前便签属性</h2>
              <Button variant="ghost" size="sm" onClick={() => navigation.openSettings?.('spark')}>
                管理属性
              </Button>
            </div>
            {note.properties.map((p) => (
              <div className="spark-property" key={p.id}>
                <label>
                  {p.name}
                  {snapshot.document.definitions.find((d) => d.id === p.definitionId)?.archived
                    ? '（已停用）'
                    : ''}
                </label>
                <SparkPropertyInput
                  property={p}
                  disabled={!ready}
                  onChange={(value) =>
                    run(() =>
                      session.edit(note.id, {
                        properties: note.properties.map((x) =>
                          x.id === p.id ? { ...x, value } : x,
                        ),
                      }),
                    )
                  }
                  onPreserve={() => run(() => session.preserveAsText(note.id, p))}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`移除属性 ${p.name}`}
                  disabled={!ready}
                  onClick={() =>
                    run(() =>
                      session.edit(note.id, {
                        properties: note.properties.filter((x) => x.id !== p.id),
                      }),
                    )
                  }
                >
                  <X />
                </Button>
              </div>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                run(() => {
                  session.attach(note.id, property)
                  setProperty('')
                })
              }}
            >
              <NativeSelect
                aria-label="选择已有属性"
                value={property}
                onChange={(e) => setProperty(e.target.value)}
                disabled={!ready}
              >
                <option value="">选择已有属性</option>
                {snapshot.document.definitions
                  .filter(
                    (d) => !d.archived && !note.properties.some((p) => p.definitionId === d.id),
                  )
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
              </NativeSelect>
              <Button variant="outline" disabled={!ready || !property}>
                添加属性
              </Button>
              <p className="workspace-status">
                增删后，下一条会使用同样的属性组合，填写的值不会复制。
              </p>
            </form>
          </aside>
        </div>
      ) : (
        !id && (
          <div className="spark-board">
            {snapshot.document.notes.map((n) => (
              <SparkCard
                key={n.id}
                note={n}
                colors={colors}
                disabled={deleting || !ready}
                onOpen={() => void navigation.openSpark(n.id)}
                onColor={(colorSlot) => run(() => session.edit(n.id, { colorSlot }))}
                onDelete={() => {
                  if (
                    deleting ||
                    !window.confirm(`删除灵感“${n.title || '未命名灵感'}”？此操作需要保存后生效。`)
                  )
                    return
                  setDeleting(true)
                  void session.removeAndSave(n.id).finally(() => setDeleting(false))
                }}
              />
            ))}
            {!snapshot.document.notes.length && !snapshot.loading && (
              <div className="spark-empty">
                <Sparkles />
                <p>记下一个以后想展开的念头</p>
                <p>新建灵感后可以编辑正文和属性。</p>
              </div>
            )}
          </div>
        )
      )}
      <span className="sr-only" role="status">
        {snapshot.saving ? '灵感保存中' : snapshot.dirty ? '灵感有未保存修改' : '灵感已保存'}
      </span>
    </section>
  )
}
