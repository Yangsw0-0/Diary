import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Plus, Sparkles, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SaveIndicator } from '@/shared/SaveIndicator'
import { useNavigation } from '@/shared/NavigationContext'
import type { SparkSession } from '@/application/SparkSession'
import type { SparkProperty } from '@/domain/Spark'
import './spark.css'

function PropertyName({
  property,
  commit,
  disabled,
}: {
  property: SparkProperty
  commit: (name: string) => void
  disabled: boolean
}) {
  const [name, setName] = useState(property.name)
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setName(property.name)
  }, [property.name])
  return (
    <input
      disabled={disabled}
      aria-label={`属性名称 ${property.name}`}
      value={name}
      maxLength={40}
      onFocus={() => {
        focused.current = true
      }}
      onChange={(e) => {
        const next = e.target.value
        setName(next)
        if (next.trim()) commit(next)
      }}
      onBlur={() => {
        focused.current = false
        commit(name)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
    />
  )
}
export function SparkPanel({
  session,
  active = true,
}: {
  session: SparkSession
  active?: boolean
}) {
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
  useEffect(() => {
    if (active && snapshot.loaded) navigation.restoreScroll()
  }, [active, id, snapshot.loaded, navigation.restoreScroll])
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
      <header className="spark-header">
        <div>
          <p className="eyebrow">SPARK</p>
          <h1>{id ? '灵感详情' : '灵感'}</h1>
          <p className="workspace-status">{id ? '在卡片中整理一条想法' : '随手记下闪过的想法'}</p>
        </div>
        <div className="spark-actions">
          <SaveIndicator
            state={state}
            label="保存灵感"
            title={snapshot.error ?? (snapshot.dirty ? '尚未保存，点击重试' : '灵感已保存')}
            onSave={() => void session.flush()}
          />
          {id ? (
            <Button
              variant="ghost"
              aria-label="返回灵感列表"
              onClick={() => void navigation.openSpark(null)}
            >
              <X />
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
        </div>
      </header>
      {(snapshot.error || notice) && (
        <div className="spark-error" role="alert">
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
        </div>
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
            <h2>属性</h2>
            {note.properties.map((p) => (
              <div className="spark-property" key={p.id}>
                <PropertyName
                  disabled={!ready}
                  property={p}
                  commit={(name) =>
                    run(() =>
                      session.edit(note.id, {
                        properties: note.properties.map((x) =>
                          x.id === p.id ? { ...x, name } : x,
                        ),
                      }),
                    )
                  }
                />
                <input
                  aria-label={`属性值 ${p.name}`}
                  value={p.value}
                  maxLength={500}
                  disabled={!ready}
                  onChange={(e) =>
                    run(() =>
                      session.edit(note.id, {
                        properties: note.properties.map((x) =>
                          x.id === p.id ? { ...x, value: e.target.value } : x,
                        ),
                      }),
                    )
                  }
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
                  session.edit(note.id, {
                    properties: [
                      ...note.properties,
                      { id: crypto.randomUUID(), name: property, value: '' },
                    ],
                  })
                  setProperty('')
                })
              }}
            >
              <input
                aria-label="新属性名称"
                placeholder="新属性名称"
                value={property}
                maxLength={40}
                disabled={!ready}
                onChange={(e) => setProperty(e.target.value)}
              />
              <Button variant="outline" disabled={!ready} type="submit">
                <Plus />
                添加属性
              </Button>
            </form>
            <Button
              variant="ghost"
              className="spark-delete"
              disabled={!ready}
              onClick={() => {
                if (
                  window.confirm(
                    `删除灵感「${note.title || '未命名灵感'}」？此操作会在保存后移除记录。`,
                  )
                )
                  run(() => {
                    session.remove(note.id)
                    void navigation.openSpark(null)
                  })
              }}
            >
              <Trash2 />
              删除灵感…
            </Button>
          </aside>
        </div>
      ) : (
        !id && (
          <div className="spark-board">
            {snapshot.document.notes.map((n, i) => (
              <button
                key={n.id}
                className="spark-card"
                style={{ '--spark-tilt': `${i % 2 ? 0.4 : -0.4}deg` } as React.CSSProperties}
                onClick={() => void navigation.openSpark(n.id)}
              >
                <h2>{n.title || '未命名灵感'}</h2>
                <dl>
                  {n.properties
                    .filter((p) => p.value.trim())
                    .map((p) => (
                      <div key={p.id} title={`${p.name}：${p.value}`}>
                        <dt>{p.name}</dt>
                        <dd>{p.value}</dd>
                      </div>
                    ))}
                </dl>
              </button>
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
