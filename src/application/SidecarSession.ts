import { appMessage, type SidecarGateway } from '@/infrastructure/SidecarGateway'

interface Snapshot<T> {
  value: T
  loaded: boolean
  loading: boolean
  dirty: boolean
  saving: boolean
  error: string | null
  detached: boolean
  diaryId: string | null
}

export class SidecarSession<T> {
  private snapshot: Snapshot<T>
  private readonly listeners = new Set<() => void>()
  private revision: string | null = null
  private generation = 0
  private suspended = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private pending: Promise<boolean> | null = null
  private loading: Promise<void> | null = null
  private binding: { revision: string; rebind: boolean } | null = null

  private readonly gateway: SidecarGateway
  readonly root: string
  readonly date: string | null
  private readonly empty: (id: string | null) => T
  private readonly decode: (json: unknown) => T

  constructor(
    gateway: SidecarGateway,
    root: string,
    date: string | null,
    empty: (id: string | null) => T,
    decode: (json: unknown) => T,
  ) {
    this.gateway = gateway
    this.root = root
    this.date = date
    this.empty = empty
    this.decode = decode
    this.snapshot = {
      value: empty(null),
      loaded: false,
      loading: false,
      dirty: false,
      saving: false,
      error: null,
      detached: false,
      diaryId: null,
    }
  }

  getSnapshot = () => this.snapshot
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  private publish(next: Partial<Snapshot<T>>) {
    this.snapshot = { ...this.snapshot, ...next }
    for (const listener of this.listeners) listener()
  }

  suspend(value: boolean) {
    this.suspended = value
  }

  update(fn: (previous: T) => T, binding?: { revision: string; rebind: boolean }) {
    if (this.suspended) {
      this.publish({ error: '正在切换日记文件夹，请稍候' })
      return false
    }
    if (this.snapshot.loading) return false
    if (!this.snapshot.loaded || (this.snapshot.detached && !binding?.rebind)) return false
    const next = fn(this.snapshot.value)
    if (next === this.snapshot.value) return true
    if (binding) this.binding = binding
    this.generation++
    this.publish({ value: next, dirty: true, detached: false, error: null })
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush(), 600)
    return true
  }

  load = async (discard = false): Promise<void> => {
    if (this.loading) return this.loading
    if (this.snapshot.saving || (this.snapshot.dirty && !discard)) return
    if (this.timer) clearTimeout(this.timer)
    this.publish({ loading: true })
    const operation = async () => {
      try {
        const { file, diaryId } = await this.gateway.read(this.root, this.date)
        const value = file ? this.decode(JSON.parse(file.json)) : this.empty(diaryId)
        this.revision = file?.revision ?? null
        this.binding = null
        const detached = !!(
          this.date &&
          file &&
          (value as { diaryId?: string }).diaryId !== diaryId
        )
        this.publish({ value, loaded: true, dirty: false, detached, diaryId, error: null })
      } catch (reason) {
        this.publish({ error: appMessage(reason) })
      } finally {
        this.publish({ loading: false })
        this.loading = null
      }
    }
    this.loading = operation()
    return this.loading
  }

  getRevision = () => this.revision

  ensureLoaded = () => (this.snapshot.loaded ? Promise.resolve() : this.load())

  flush = async (): Promise<boolean> => {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.pending) return this.pending
    if (!this.snapshot.dirty) return true
    const run = async () => {
      this.publish({ saving: true, error: null })
      try {
        while (this.snapshot.dirty) {
          const generation = this.generation
          const result = await this.gateway.save({
            root: this.root,
            date: this.date,
            json: JSON.stringify(this.snapshot.value),
            expectedRevision: this.revision,
            diaryRevision: this.binding?.revision ?? null,
            rebind: this.binding?.rebind ?? false,
          })
          this.revision = result.revision
          if (generation === this.generation) this.publish({ dirty: false })
        }
        return true
      } catch (reason) {
        this.publish({ error: appMessage(reason) })
        return false
      } finally {
        this.publish({ saving: false })
        this.pending = null
      }
    }
    this.pending = run()
    return this.pending
  }
}
