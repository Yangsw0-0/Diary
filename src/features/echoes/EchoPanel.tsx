import { invoke } from '@tauri-apps/api/core'
import { EchoRecovery } from './EchoRecovery'
import { bindDiary } from '@/features/footprints/RelatedContent'
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { Maximize2, Minimize2, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ActionMenu } from '@/shared/ActionMenu'
import { useNavigation } from '@/shared/NavigationContext'
import type { JournalSidecars } from '@/application/JournalSidecars'
import { updateEchoPreferences, useEchoPreferences } from '@/application/EchoPreferences'
import { buildEchoRequest, type RequestSnapshot, type ShareScope } from '@/application/EchoRequest'
import {
  type EchoDocument,
  echoMessage,
  type EchoMessage,
  type EchoThread,
  type MessageKind,
} from '@/domain/Echo'
import type { Anchor } from '@/domain/Footprints'
import { cancelNetwork, sendEcho } from '@/infrastructure/EchoNetwork'
import { appMessage } from '@/infrastructure/SidecarGateway'
import { EchoComposer } from './EchoComposer'
import { EchoMessages } from './EchoMessages'

export interface EchoAction {
  type: 'new' | 'ai' | 'paste' | 'related'
  anchor: Anchor | null
  date: string
  sequence: number
  ids?: string[]
}
interface Props {
  sidecars: JournalSidecars
  date: string
  markdown: string
  prepare: () => Promise<string | null>
  visible: boolean
  action: EchoAction | null
  close: () => void
  getSelection: () => Anchor | null
  reveal: (anchor: Anchor) => boolean
  hasAnchor: (anchor: Anchor) => boolean
}
interface Preview {
  input: RequestSnapshot
  role: string
  avatar: string
  question: string
  original?: string
}
export function EchoPanel({
  sidecars,
  date,
  markdown,
  prepare,
  visible,
  action,
  close,
  getSelection,
  reveal,
  hasAnchor,
}: Props) {
  const prefs = useEchoPreferences()
  const navigation = useNavigation()
  const store = sidecars.echo(date)
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [id, setId] = useState('')
  const [inspectDetached, setInspectDetached] = useState(false)
  const [mode, setMode] = useState<'local' | 'ai'>('local')
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [anchorFilter, setAnchorFilter] = useState<Anchor | null>(null)
  const [bubbleFilter, setBubbleFilter] = useState<string[] | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [retry, setRetry] = useState<string | undefined>()
  const [scopeUsed, setScopeUsed] = useState<ShareScope>('none')
  const [error, setError] = useState('')
  const [width, setWidth] = useState(prefs.width)
  const [threadMenu, setThreadMenu] = useState<{ x: number; y: number } | null>(null)
  const lastAction = useRef(0)
  const creating = useRef(false)
  const panel = useRef<HTMLElement>(null)
  const entries = snapshot.detached && !inspectDetached ? [] : snapshot.value.threads
  const displayed = entries.filter((thread) =>
    bubbleFilter
      ? bubbleFilter.includes(thread.id)
      : !anchorFilter ||
        (thread.anchor?.quote === anchorFilter.quote &&
          thread.anchor?.before === anchorFilter.before &&
          thread.anchor?.after === anchorFilter.after),
  )
  const thread = displayed.find((thread) => thread.id === id) ?? displayed[0]
  const role = prefs.roles.find(
    (candidate) => candidate.id === (thread?.roleId || prefs.defaultRole) && !candidate.archived,
  )
  const service = prefs.services.find((candidate) => candidate.id === role?.service)
  const draftKey = thread ? `${thread.id}/${mode}/${role?.id ?? ''}` : ''
  const draft = snapshot.value.drafts?.[draftKey] ?? ''
  const jobKey = `${store.root}/${date}/${thread?.id ?? ''}`
  const job = sidecars.jobs.get(jobKey)
  const running = !!job
  const composerRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    void store.ensureLoaded()
    const refresh = () => {
      if (visible) void store.load()
    }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [store, visible])

  function changeThread(threadId: string, update: (value: EchoThread) => EchoThread) {
    store.update((document) => ({
      ...document,
      threads: document.threads.map((thread) => (thread.id === threadId ? update(thread) : thread)),
    }))
  }
  function saveDraft(text: string) {
    if (!draftKey) return
    store.update((doc) => ({ ...doc, drafts: { ...doc.drafts, [draftKey]: text } }))
  }
  function saveLocal(kind: MessageKind, source: string) {
    if (!thread || !draft.trim()) return
    store.update((doc) => ({
      ...doc,
      drafts: { ...doc.drafts, [draftKey]: '' },
      threads: doc.threads.map((t) =>
        t.id === thread.id
          ? { ...t, messages: [...t.messages, echoMessage(kind, draft, source.trim())] }
          : t,
      ),
    }))
  }
  async function create(anchor: Anchor | null) {
    if (creating.current || !snapshot.loaded || snapshot.detached) return
    creating.current = true
    try {
      const revision = await prepare()
      if (!revision) {
        setError('请先保存这篇日记')
        return
      }
      const diaryId = await bindDiary(store.root, date, revision)
      const next: EchoThread = {
        id: crypto.randomUUID(),
        name: anchor?.quote.trim().replace(/\s+/g, ' ').slice(0, 28) || '整篇回响',
        anchor,
        roleId: prefs.defaultRole,
        messages: [],
      }
      store.update((doc) => ({ ...doc, diaryId, threads: [...doc.threads, next] }), {
        revision,
        rebind: false,
      })
      setId(next.id)
      setAnchorFilter(null)
      setBubbleFilter(null)
      setTimeout(() => composerRef.current?.querySelector('textarea')?.focus(), 0)
    } catch (reason) {
      setError(appMessage(reason))
    } finally {
      creating.current = false
    }
  }
  useEffect(() => {
    if (
      !visible ||
      !action ||
      action.date !== date ||
      action.sequence === lastAction.current ||
      !snapshot.loaded ||
      snapshot.detached
    )
      return
    lastAction.current = action.sequence
    if (action.type === 'related') {
      setBubbleFilter(action.ids ?? null)
      setAnchorFilter(action.ids ? null : action.anchor)
      if (action.ids?.[0]) setId(action.ids[0])
    } else {
      setMode(action.type === 'ai' ? 'ai' : 'local')
      void create(action.anchor)
    }
  }, [action, snapshot.loaded, snapshot.detached, visible])
  useEffect(() => {
    if (!visible) return
    const handle = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || preview || threadMenu || restoreOpen)
        return
      event.stopPropagation()
      if (expanded) setExpanded(false)
      else close()
    }
    const save = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') void store.flush()
    }
    window.addEventListener('keydown', handle)
    panel.current?.addEventListener('keydown', save)
    const current = panel.current
    return () => {
      window.removeEventListener('keydown', handle)
      current?.removeEventListener('keydown', save)
    }
  }, [visible, expanded, preview, threadMenu, restoreOpen, close, store])

  useEffect(() => {
    const element = panel.current?.parentElement
    if (!element) return
    element.style.setProperty('--companion-width', `${width}px`)
    return () => {
      element.style.removeProperty('--companion-width')
    }
  }, [width])
  function requestPreview(scope: ShareScope, history: string) {
    if (!role || !service || !thread) return null
    setError('')
    setScopeUsed(scope)
    const index = retry ? thread.messages.findIndex((m) => m.id === retry) : -1
    const question = index >= 0 ? thread.messages[index]!.body : draft
    const input = buildEchoRequest(
      service,
      role,
      index >= 0 ? thread.messages.slice(0, index) : thread.messages,
      history,
      scope,
      thread.anchor,
      markdown,
      question,
    )
    if (!question.trim() || !input.model || !service.base) return null
    setPreview({
      input,
      role: role.name,
      avatar: role.avatar,
      question,
      ...(index >= 0 && retry ? { original: retry } : {}),
    })
    return input
  }
  function generate() {
    if (!preview || !thread || sidecars.jobs.has(jobKey)) return
    const captured = preview
    setPreview(null)
    setRetry(undefined)
    const requestId = crypto.randomUUID()
    const question = echoMessage('question', captured.question, '我')
    if (!captured.original && scopeUsed !== 'none') {
      question.sentContent = captured.input.messages.at(-1)?.content ?? question.body
    }
    const variantOf = captured.original ?? question.id
    const answer: EchoMessage = {
      ...echoMessage('answer', '', captured.role),
      model: captured.input.model,
      avatar: captured.avatar,
      recipient: new URL(captured.input.base).host,
      requestId,
      variantOf,
      selected: true,
      state: 'running',
    }
    const threadId = thread.id
    const updateAnswer = (change: Partial<EchoMessage>) =>
      changeThread(threadId, (current) => ({
        ...current,
        messages: current.messages.map((m) => (m.id === answer.id ? { ...m, ...change } : m)),
      }))
    const updated = store.update((doc) => ({
      ...doc,
      drafts: { ...doc.drafts, [draftKey]: '' },
      threads: doc.threads.map((t) => {
        if (t.id !== threadId) return t
        const previous = t.messages.map((m) =>
          m.variantOf === variantOf ? { ...m, selected: false } : m,
        )
        if (!captured.original) return { ...t, messages: [...previous, question, answer] }
        const position =
          previous.findLastIndex((m) => m.id === variantOf || m.variantOf === variantOf) + 1
        return {
          ...t,
          messages: [...previous.slice(0, position), answer, ...previous.slice(position)],
        }
      }),
    }))
    if (!updated) return
    const entry = { id: requestId, date, completion: Promise.resolve(), stopped: false }
    sidecars.jobs.set(jobKey, entry)
    let text = ''
    let timer: ReturnType<typeof setTimeout> | undefined
    let finalState: EchoMessage['state'] = 'complete'
    entry.completion = (async () => {
      try {
        if (!(await store.flush())) throw new Error('请求发送前无法保存对话')
        if (entry.stopped) {
          finalState = 'stopped'
          return
        }
        await sendEcho(store.root, requestId, captured.input, (delta) => {
          text += delta
          timer ??= setTimeout(() => {
            timer = undefined
            updateAnswer({ body: text })
          }, 50)
        })
        if (!text.trim()) throw new Error('服务未返回可阅读的回答')
      } catch (reason) {
        finalState = entry.stopped ? 'stopped' : 'error'
        if (!entry.stopped) setError(appMessage(reason))
      } finally {
        if (timer) clearTimeout(timer)
        sidecars.jobs.delete(jobKey)
        updateAnswer({ body: text, state: entry.stopped ? 'stopped' : finalState })
        await store.flush()
      }
    })()
  }
  function rebind() {
    if (!window.confirm('将这份保留的回响关联到当前日记？每条引用仍会独立校验。')) return
    void prepare().then((revision) => {
      if (revision)
        store.update((doc) => ({ ...doc, diaryId: snapshot.diaryId ?? doc.diaryId }), {
          revision,
          rebind: true,
        })
      else setError('请先保存当前日记')
    })
  }
  async function archive() {
    const expectedRevision = store.getRevision()
    if (
      !expectedRevision ||
      snapshot.dirty ||
      !window.confirm('将旧回响保存在恢复区，并为当前日记腾出位置？')
    )
      return
    try {
      await invoke('archive_echo', { root: store.root, date, expectedRevision })
      await store.load(true)
      setError('')
    } catch (reason) {
      setError(appMessage(reason))
    }
  }
  const restoreAttempt = useRef(false)
  async function restore(document: EchoDocument) {
    if (restoreAttempt.current) return store.flush()
    const revision = await prepare()
    if (!revision) throw new Error('请先保存当前日记')
    const diaryId = await bindDiary(store.root, date, revision)
    const result = store.update(
      (doc) => {
        const seen = new Set(doc.threads.map((thread) => thread.id))
        const incoming = document.threads.filter((thread) => !seen.has(thread.id))
        const imported = new Set(incoming.map((thread) => thread.id))
        return {
          ...doc,
          diaryId,
          threads: [...doc.threads, ...incoming],
          drafts: {
            ...doc.drafts,
            ...Object.fromEntries(
              Object.entries(document.drafts ?? {}).filter(([key]) =>
                imported.has(key.split('/')[0]!),
              ),
            ),
          },
        }
      },
      { revision, rebind: false },
    )
    if (!result) throw new Error('当前回响尚不可编辑')
    restoreAttempt.current = true
    return store.flush()
  }
  return (
    <aside
      className={`echo-panel ${expanded ? 'expanded' : ''}`}
      ref={panel}
      hidden={!visible}
      style={{ '--echo-width': `${width}px` } as CSSProperties}
      aria-label="回响"
    >
      <button
        type="button"
        className="echo-resize"
        title="拖动或用方向键调整宽度"
        aria-label="调整回响栏宽度"
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
          e.preventDefault()
          const next = Math.min(640, Math.max(300, width + (e.key === 'ArrowLeft' ? 20 : -20)))
          setWidth(next)
          updateEchoPreferences((p) => ({ ...p, width: next }))
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          e.currentTarget.dataset.origin = String(e.clientX)
          e.currentTarget.dataset.width = String(width)
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          setWidth(
            Math.min(
              640,
              Math.max(
                300,
                Number(e.currentTarget.dataset.width) +
                  Number(e.currentTarget.dataset.origin) -
                  e.clientX,
              ),
            ),
          )
        }}
        onPointerUp={() => updateEchoPreferences((p) => ({ ...p, width }))}
      />
      <header className="echo-panel-header">
        <strong>回响</strong>
        <select
          aria-label="选择对话"
          value={thread?.id ?? ''}
          onChange={(e) => {
            setId(e.target.value)
            setRetry(undefined)
            setPreview(null)
          }}
        >
          {displayed.length === 0 && <option value="">暂无对话</option>}
          {displayed.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <Button
          size="icon"
          variant="ghost"
          title="新建整篇回响"
          aria-label="新建整篇回响"
          disabled={!snapshot.loaded || snapshot.detached}
          onClick={() => void create(null)}
        >
          <Plus />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          aria-label={expanded ? '缩小回响' : '放大回响'}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </Button>
        <Button size="icon" variant="ghost" aria-label="关闭回响" onClick={close}>
          <X />
        </Button>
      </header>
      <div className="journal-tools echo-thread-tools">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setAnchorFilter(null)
            setBubbleFilter(null)
          }}
        >
          整篇对话
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            const a = getSelection()
            if (a) {
              setAnchorFilter(a)
              setBubbleFilter(null)
            } else setError('请先在正文选中文字')
          }}
        >
          当前选段
        </Button>
        <label className="journal-check">
          <input
            type="checkbox"
            checked={prefs.bubbles}
            onChange={(e) => {
              const bubbles = e.target.checked
              updateEchoPreferences((p) => ({ ...p, bubbles }))
            }}
          />
          段落气泡
        </label>
        {snapshot.loaded && (
          <Button
            variant="ghost"
            size="sm"
            aria-haspopup="menu"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              setThreadMenu({ x: r.left, y: r.bottom })
            }}
          >
            更多
          </Button>
        )}
        {snapshot.dirty && (
          <Button size="sm" variant="ghost" onClick={() => void store.flush()}>
            {snapshot.saving ? '保存中' : '保存'}
          </Button>
        )}
      </div>
      {(error || snapshot.error) && (
        <div className="echo-notice" role="alert">
          {error || snapshot.error}
          {snapshot.error && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void (snapshot.dirty ? store.flush() : store.load())}
              >
                重试
              </Button>
              {snapshot.dirty && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    if (window.confirm('确认放弃尚未保存的回响修改并重读磁盘？'))
                      void store.load(true)
                  }}
                >
                  重读磁盘
                </Button>
              )}
            </>
          )}
        </div>
      )}
      {snapshot.detached && (
        <div className="echo-notice" role="status">
          日记身份已变更，保留的回响需确认关联。
          <Button variant="outline" size="sm" onClick={rebind}>
            重新关联到当前日记
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setInspectDetached(!inspectDetached)}>
            {inspectDetached ? '收起旧回响' : '查看旧回响'}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void archive()}>
            隔离旧回响
          </Button>
        </div>
      )}
      {thread?.anchor && (
        <button
          type="button"
          className="echo-quote"
          onClick={() => {
            if (snapshot.detached || !reveal(thread.anchor!))
              setError('原文已变更，原引用仍保留。可用更多菜单重新关联。')
            else setError('')
          }}
        >
          {(snapshot.detached || !hasAnchor(thread.anchor)) && <strong>原文已变更 · </strong>}
          {thread.anchor.quote}
        </button>
      )}
      {thread ? (
        <>
          <EchoMessages
            key={thread.id}
            messages={thread.messages}
            requestRunning={running}
            onChange={(update) => {
              if (!snapshot.detached)
                changeThread(thread.id, (t) => ({ ...t, messages: update(t.messages) }))
            }}
            onRetry={(message) => {
              if (!message.variantOf || running || snapshot.detached) return
              const old = thread.messages.find((m) => m.id === message.variantOf)
              if (!old) {
                setError('原问题已删除，请新建提问')
                return
              }
              setMode('ai')
              setRetry(old.id)
            }}
          />
          <div ref={composerRef}>
            <EchoComposer
              key={thread.id}
              mode={mode}
              onMode={(next) => {
                setMode(next)
                setRetry(undefined)
              }}
              role={role}
              roles={prefs.roles.filter((r) => !r.archived)}
              service={service}
              onRole={(roleId) => changeThread(thread.id, (t) => ({ ...t, roleId }))}
              text={retry ? (thread.messages.find((m) => m.id === retry)?.body ?? draft) : draft}
              onText={(next) => {
                if (retry) setRetry(undefined)
                saveDraft(next)
              }}
              excerpt={!!thread.anchor}
              running={running}
              onStop={() => {
                if (job) {
                  job.stopped = true
                  void cancelNetwork(job.id).catch((reason) => setError(appMessage(reason)))
                }
              }}
              onLocal={saveLocal}
              onPreview={requestPreview}
              preview={preview?.input ?? null}
              onClosePreview={() => setPreview(null)}
              onSend={generate}
              onSettings={() => navigation.openSettings?.('roles')}
              disabled={snapshot.detached}
            />
          </div>
        </>
      ) : (
        <div className="echo-messages">
          <p className="journal-muted">
            {snapshot.loading
              ? '正在载入…'
              : snapshot.loaded
                ? '使用加号创建整篇回响，或在正文选择一段文字。'
                : '无法读取回响'}
          </p>
        </div>
      )}
      {restoreOpen && (
        <EchoRecovery root={store.root} close={() => setRestoreOpen(false)} restore={restore} />
      )}
      {threadMenu && (
        <ActionMenu x={threadMenu.x} y={threadMenu.y} onClose={() => setThreadMenu(null)}>
          {!snapshot.detached && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setThreadMenu(null)
                restoreAttempt.current = false
                setRestoreOpen(true)
              }}
            >
              恢复副本…
            </button>
          )}
          {thread && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const name = window.prompt('对话名称', thread.name)?.trim()
                  if (name) changeThread(thread.id, (t) => ({ ...t, name }))
                  setThreadMenu(null)
                }}
              >
                重命名…
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const anchor = getSelection()
                  if (anchor) {
                    changeThread(thread.id, (t) => ({ ...t, anchor }))
                    setError('')
                  } else setError('先在正文选中要关联的段落')
                  setThreadMenu(null)
                }}
              >
                关联当前选段
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  changeThread(thread.id, (t) => ({ ...t, anchor: null }))
                  setThreadMenu(null)
                }}
              >
                改为整篇回响
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(
                      [
                        `# ${thread.name}`,
                        thread.anchor ? `原文引用\n${thread.anchor.quote}` : '',
                        ...thread.messages.map(
                          (m) => `## ${m.source || m.kind}\n${m.model} ${m.createdAt}\n\n${m.body}`,
                        ),
                      ].join('\n\n'),
                    )
                    .catch(() => setError('复制失败'))
                  setThreadMenu(null)
                }}
              >
                复制完整对话
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={running || snapshot.detached}
                onClick={() => {
                  if (window.confirm('删除此对话和它的草稿？'))
                    store.update((document) => ({
                      ...document,
                      threads: document.threads.filter((t) => t.id !== thread.id),
                      drafts: Object.fromEntries(
                        Object.entries(document.drafts ?? {}).filter(
                          ([k]) => !k.startsWith(thread.id + '/'),
                        ),
                      ),
                    }))
                  setThreadMenu(null)
                }}
              >
                删除对话…
              </button>
            </>
          )}
        </ActionMenu>
      )}
    </aside>
  )
}
