import { useEffect, useState, useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { useNavigation } from '@/shared/NavigationContext'
import { useJournal } from '@/shared/JournalContext'
import { DiaryDate } from '@/domain/DiaryDate'
import { flattenNodes } from '@/domain/NodesDocument'
import { newFootprint, type Anchor, type Related } from '@/domain/Footprints'
import { appMessage } from '@/infrastructure/SidecarGateway'

export const bindDiary = (root: string, date: string, revision: string) =>
  invoke<string>('bind_related_diary', { root, date, revision, id: crypto.randomUUID() })
export const locateDiary = (root: string, link: Related) =>
  invoke<string | null>('locate_related_diary', { root, date: link.target, id: link.diaryId })
export function LinkPicker({ close, save }: { close: () => void; save: (link: Related) => void }) {
  const journal = useJournal()!
  const diaries = useSyncExternalStore(journal.diaries.subscribe, journal.diaries.getSnapshot)
  const sparks = useSyncExternalStore(journal.spark.subscribe, journal.spark.getSnapshot)
  const nodes = useSyncExternalStore(journal.nodes.subscribe, journal.nodes.getSnapshot)
  const [type, setType] = useState<Related['type']>('diary')
  const [target, setTarget] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void journal.spark.ensureLoaded()
    void journal.nodes.ensureLoaded().catch(() => {})
  }, [journal])
  const nodeItems = flattenNodes(nodes.document)
  const choices =
    type === 'diary'
      ? diaries.entries.map((entry) => ({
          id: entry.date.toString(),
          label: entry.date.toString(),
        }))
      : type === 'spark'
        ? sparks.document.notes.map((note) => ({ id: note.id, label: note.title }))
        : nodeItems.map((node) => ({ id: node.id, label: `${node.date} · ${node.title}` }))
  async function add() {
    const selected = choices.find((item) => item.id === target)
    if (!selected || busy) return
    setBusy(true)
    try {
      const entry =
        type === 'diary'
          ? diaries.entries.find((entry) => entry.date.toString() === target)
          : undefined
      const diaryId = entry ? await bindDiary(journal.root, target, entry.revision) : undefined
      save({
        id: crypto.randomUUID(),
        type,
        target,
        label: selected.label,
        ...(diaryId ? { diaryId } : {}),
      })
    } catch (reason) {
      setError(appMessage(reason))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && close()}
      title="关联内容"
      description="选择已有内容。解除关联会保留原内容。"
      footer={
        <Button disabled={!target || busy} onClick={() => void add()}>
          添加关联
        </Button>
      }
    >
      <div className="journal-form">
        <label>
          类型
          <select
            value={type}
            onChange={(e) => {
              setType(e.target.value as Related['type'])
              setTarget('')
            }}
          >
            <option value="diary">日记整篇</option>
            <option value="spark">灵感</option>
            <option value="node">节点</option>
          </select>
        </label>
        <label>
          目标
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">选择…</option>
            {choices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.label || '无标题'}
              </option>
            ))}
          </select>
        </label>
        {error && <p role="alert">{error}</p>}
      </div>
    </Dialog>
  )
}

export function LinkRows({ links, remove }: { links: Related[]; remove: (id: string) => void }) {
  const navigation = useNavigation()
  const journal = useJournal()!
  const [error, setError] = useState('')
  async function open(link: Related) {
    setError('')
    try {
      if (link.type === 'diary') {
        const target = link.diaryId ? await locateDiary(journal.root, link) : null
        if (!target) throw new Error('原日记已移除或身份改变。可解除关联后重新选择。')
        if (link.anchor) journal.jump = { date: target, anchor: link.anchor }
        if (!(await navigation.openDiary(DiaryDate.parse(target))))
          throw new Error('无法打开关联日记')
        if (link.anchor) window.dispatchEvent(new Event('diary-footprint-jump'))
      } else if (link.type === 'spark') {
        await journal.spark.ensureLoaded()
        if (!journal.spark.getSnapshot().document.notes.some((n) => n.id === link.target))
          throw new Error('原灵感已移除，可解除或添加新的关联')
        await navigation.openSpark(link.target)
      } else {
        await journal.nodes.ensureLoaded()
        if (!flattenNodes(journal.nodes.getSnapshot().document).some((n) => n.id === link.target))
          throw new Error('原节点已移除，可解除或添加新的关联')
        if (await navigation.openModule('nodes')) journal.nodes.focus(link.target)
      }
    } catch (reason) {
      setError(appMessage(reason))
    }
  }
  return (
    <>
      <ul className="foot-config-list">
        {links.map((link) => (
          <li key={link.id}>
            <button type="button" className="journal-link" onClick={() => void open(link)}>
              {link.label}
              {link.anchor ? ' · 选段' : ''}
            </button>
            <Button variant="ghost" size="sm" onClick={() => remove(link.id)}>
              解除关联
            </Button>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </>
  )
}

export function DiaryFootprintPicker({
  date,
  anchor,
  prepare,
  close,
}: {
  date: string
  anchor: Anchor | null
  prepare: () => Promise<string | null>
  close: () => void
}) {
  const journal = useJournal()!
  const store = journal.sidecars.footprints()
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [selected, setSelected] = useState('')
  const [name, setName] = useState(anchor?.quote.trim().replace(/\s+/g, ' ').slice(0, 120) ?? '')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [applied, setApplied] = useState(false)
  useEffect(() => {
    void store.ensureLoaded()
  }, [store])
  async function add() {
    setPending(true)
    setError('')
    try {
      if (!applied) {
        const revision = await prepare()
        if (!revision) throw new Error('请先保存日记')
        const diaryId = await bindDiary(journal.root, date, revision)
        const link: Related = {
          id: crypto.randomUUID(),
          type: 'diary',
          target: date,
          label: date,
          diaryId,
          ...(anchor ? { anchor } : {}),
        }
        const item = selected
          ? snapshot.value.items.find((i) => i.id === selected)
          : newFootprint(name, null)
        if (!item || !item.name.trim()) throw new Error('请选择或命名足迹')
        store.update((doc) => ({
          ...doc,
          items: selected
            ? doc.items.map((i) => (i.id === selected ? { ...i, links: [...i.links, link] } : i))
            : [...doc.items, { ...item, links: [link] }],
        }))
        setApplied(true)
      }
      if (await store.flush()) close()
      else setError(store.getSnapshot().error ?? '关联尚未保存')
    } catch (reason) {
      setError(appMessage(reason))
    } finally {
      setPending(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !pending && close()}
      title="关联足迹"
      description={anchor ? '使用当前选段建立关联。' : '关联整篇日记。'}
      footer={
        <Button
          disabled={!snapshot.loaded || pending || (!selected && !name.trim())}
          onClick={() => void add()}
        >
          {applied ? '重试保存' : '保存关联'}
        </Button>
      }
    >
      <div className="journal-form">
        {anchor && <blockquote className="echo-content">{anchor.quote}</blockquote>}
        <label>
          足迹对象
          <select value={selected} onChange={(e) => setSelected(e.target.value)} disabled={applied}>
            <option value="">新建足迹</option>
            {snapshot.value.items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </label>
        {!selected && (
          <label>
            新条目名称
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={200}
              disabled={applied}
            />
          </label>
        )}
        {(error || snapshot.error) && <p role="alert">{error || snapshot.error}</p>}
      </div>
    </Dialog>
  )
}
