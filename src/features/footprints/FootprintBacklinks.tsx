import { useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { useJournal } from '@/shared/JournalContext'
import { NavigationContext } from '@/shared/NavigationContext'
import { newFootprint, type Related } from '@/domain/Footprints'

const empty = () => null
const subscribe = () => () => {}
export function FootprintBacklinks({
  target,
  active,
}: {
  target: Pick<Related, 'type' | 'target' | 'label'>
  active: boolean
}) {
  const journal = useJournal()
  const navigation = useContext(NavigationContext)
  const store = journal?.sidecars.footprints()
  const snapshot = useSyncExternalStore(store?.subscribe ?? subscribe, store?.getSnapshot ?? empty)
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [applied, setApplied] = useState(false)
  useEffect(() => {
    if (active) void store?.ensureLoaded()
  }, [active, store])
  if (!store || !snapshot || !active || !navigation) return null
  const links = snapshot.value.items.filter((item) =>
    [...item.links, ...item.experiences.flatMap((e) => e.links)].some(
      (link) => link.type === target.type && link.target === target.target,
    ),
  )
  async function save() {
    if (!store || busy) return
    setBusy(true)
    try {
      if (!applied) {
        const link = { ...target, id: crypto.randomUUID() }
        store.update((doc) => ({
          ...doc,
          items: selected
            ? doc.items.map((item) =>
                item.id === selected ? { ...item, links: [...item.links, link] } : item,
              )
            : [...doc.items, { ...newFootprint(name, null), links: [link] }],
        }))
        setApplied(true)
      }
      if (await store.flush()) setOpen(false)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setSelected('')
          setName(target.label)
          setApplied(false)
          setOpen(true)
        }}
      >
        足迹{links.length ? ` ${links.length}` : ''}
      </Button>
      {open && (
        <Dialog
          open
          onOpenChange={(next) => !next && !busy && setOpen(false)}
          title="关联足迹"
          description={target.label}
          footer={
            <Button
              disabled={busy || !snapshot.loaded || (!selected && !name.trim())}
              onClick={() => void save()}
            >
              {applied ? '重试保存' : '关联足迹'}
            </Button>
          }
        >
          <div className="journal-form">
            {links.length > 0 && (
              <ul className="foot-config-list">
                {links.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="journal-link"
                      onClick={() => {
                        setOpen(false)
                        void navigation?.openFootprint?.(item.id)
                      }}
                    >
                      {item.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <label>
              已有对象
              <select
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
                disabled={applied}
              >
                <option value="">新建足迹</option>
                {snapshot.value.items
                  .filter((item) => !links.includes(item))
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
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
            {snapshot.error && <p role="alert">{snapshot.error}</p>}
          </div>
        </Dialog>
      )}
    </>
  )
}
