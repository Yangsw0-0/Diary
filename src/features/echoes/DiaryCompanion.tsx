import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { MessagesSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useJournal } from '@/shared/JournalContext'
import { useNavigation } from '@/shared/NavigationContext'
import { useEchoPreferences } from '@/application/EchoPreferences'
import type { EditorAdapter } from '@/application/EditorAdapter'
import type { DiarySession } from '@/application/DiarySession'
import type { Anchor } from '@/domain/Footprints'
import { DiaryFootprintPicker, locateDiary } from '@/features/footprints/RelatedContent'
import { EchoPanel, type EchoAction } from './EchoPanel'

const noopSubscribe = () => () => {}
const noEcho = () => null
export function useDiaryCompanion(
  session: DiarySession,
  date: string | undefined,
  revision: string | null,
  markdown: string,
) {
  const journal = useJournal()
  const navigation = useNavigation()
  const prefs = useEchoPreferences()
  const store = journal && date ? journal.sidecars.echo(date) : null
  const snapshot = useSyncExternalStore(
    store?.subscribe ?? noopSubscribe,
    store?.getSnapshot ?? noEcho,
  )
  const footprints = journal?.sidecars.footprints()
  const links = useSyncExternalStore(
    footprints?.subscribe ?? noopSubscribe,
    footprints?.getSnapshot ?? noEcho,
  )
  const [linked, setLinked] = useState<string[]>([])
  const [adapter, setAdapter] = useState<EditorAdapter | null>(null)
  const [host, setHost] = useState<HTMLElement | null>(null)
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState<EchoAction | null>(null)
  const [picker, setPicker] = useState<{ anchor: Anchor | null } | null>(null)
  const [notice, setNotice] = useState('')
  const toolbar = useRef<HTMLButtonElement>(null)
  const scroll = useRef(0)
  const sequence = useRef(0)
  const active = navigation.view.moduleId === 'diary'
  const entries = snapshot?.detached ? undefined : snapshot?.value.threads
  const markers = useMemo(
    () =>
      snapshot?.detached
        ? []
        : (entries ?? []).flatMap((thread) =>
            thread.anchor ? [{ id: thread.id, anchor: thread.anchor }] : [],
          ),
    [entries, snapshot?.detached],
  )
  useEffect(() => {
    if (active) {
      void store?.ensureLoaded()
      void footprints?.ensureLoaded()
    }
  }, [store, footprints, active])
  useEffect(() => {
    if (!journal || !date || !active) return
    let current = true
    const items = links?.value.items ?? []
    const targets = items.flatMap((item) =>
      [...item.links, ...item.experiences.flatMap((e) => e.links)]
        .filter((link) => link.type === 'diary' && link.diaryId)
        .map((link) => ({ item, link })),
    )
    const owned = targets
      .filter(({ link }) => link.diaryId === snapshot?.diaryId && snapshot?.diaryId)
      .map(({ item }) => item.id)
    setLinked([...new Set(owned)])
    if (owned.length || !targets.length || targets.length > 80) return
    void Promise.all(
      targets.map(async ({ link, item }) =>
        (await locateDiary(journal.root, link).catch(() => null)) === date ? item.id : null,
      ),
    ).then((ids) => {
      if (current) setLinked([...new Set(ids.filter((id): id is string => id !== null))])
    })
    return () => {
      current = false
    }
  }, [journal, date, active, links?.value.items, snapshot?.diaryId])

  const close = useCallback(() => {
    setOpen(false)
    if (host)
      requestAnimationFrame(() => {
        const body = host.querySelector('.module-content')
        if (body) body.scrollTop = scroll.current
        toolbar.current?.focus({ preventScroll: true })
      })
  }, [host])
  const show = useCallback(() => {
    if (!open) scroll.current = host?.querySelector('.module-content')?.scrollTop ?? 0
    setOpen(true)
  }, [host, open])
  const action = useCallback(
    (type: EchoAction['type'] | 'footprint', anchor: Anchor | null, ids?: string[]) => {
      if (type === 'footprint') {
        setPicker({ anchor })
        return
      }
      if (!date) return
      setPending({ type, anchor, date, sequence: ++sequence.current, ...(ids ? { ids } : {}) })
      show()
    },
    [show, date],
  )
  useEffect(() => {
    if (journal && adapter && active)
      adapter.configureEcho?.(markers, revision ?? '', prefs.bubbles, (ids) =>
        action('related', null, ids),
      )
  }, [adapter, markers, revision, prefs.bubbles, action, active, journal])
  useEffect(() => {
    const jump = () => {
      if (!adapter || !active || !journal?.jump || journal.jump.date !== date) return
      const { anchor } = journal.jump
      journal.jump = null
      setNotice(adapter.revealAnchor?.(anchor) ? '' : '原文已变更，无法定位足迹引用。')
    }
    jump()
    window.addEventListener('diary-footprint-jump', jump)
    return () => window.removeEventListener('diary-footprint-jump', jump)
  }, [adapter, active, date, journal])
  const readSelection = () => adapter?.selectedAnchor?.(revision ?? '') ?? null
  const prepare = async () => {
    const before = session.getSnapshot().selected?.date.toString()
    if (before !== date || !(await session.flushPendingEditor())) return null
    const after = session.getSnapshot().selected
    return after?.date.toString() === date ? (after?.revision ?? null) : null
  }
  const companion =
    journal && date && host && store
      ? createPortal(
          <EchoPanel
            key={date}
            sidecars={journal.sidecars}
            date={date}
            markdown={markdown}
            prepare={prepare}
            visible={open && active}
            action={pending}
            close={close}
            getSelection={readSelection}
            reveal={(anchor) => adapter?.revealAnchor?.(anchor) ?? false}
            hasAnchor={(anchor) => adapter?.hasAnchor?.(anchor) ?? false}
          />,
          host,
        )
      : null
  const tools =
    journal && date ? (
      <>
        <Button
          ref={toolbar}
          size="sm"
          variant={open ? 'secondary' : 'ghost'}
          aria-expanded={open}
          title="显示或收起回响"
          onClick={() => (open ? close() : show())}
        >
          <MessagesSquare aria-hidden="true" />
          回响{entries?.length ? ` ${entries.length}` : ''}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          title="关联足迹"
          onClick={() => setPicker({ anchor: readSelection() })}
        >
          关联足迹
        </Button>
        {linked.slice(0, 3).map((id) => (
          <Button
            key={id}
            size="sm"
            variant="ghost"
            onClick={() => void navigation.openFootprint?.(id)}
          >
            {links?.value.items.find((item) => item.id === id)?.name}
          </Button>
        ))}
      </>
    ) : null
  const getHost = useCallback((element: HTMLElement | null) => {
    setHost(element?.closest<HTMLElement>('.workspace-panels') ?? null)
  }, [])
  return {
    tools,
    companion,
    getHost,
    setAdapter,
    readSelection,
    action,
    enabled: !!journal,
    notice,
    picker:
      picker && journal && date ? (
        <DiaryFootprintPicker
          date={date}
          anchor={picker.anchor}
          prepare={prepare}
          close={() => setPicker(null)}
        />
      ) : null,
  }
}
