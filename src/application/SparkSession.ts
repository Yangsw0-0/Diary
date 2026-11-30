import { decodeSpark, emptySpark, type SparkDocument, type SparkNote } from '@/domain/Spark'
import type { SparkRepository } from '@/domain/SparkRepository'
import { todayDate } from './DiarySession'
export interface SparkSnapshot {
  readonly document: SparkDocument
  readonly loaded: boolean
  readonly loading: boolean
  readonly dirty: boolean
  readonly saving: boolean
  readonly error: string | null
  readonly blocked: boolean
}
const fresh = (): SparkSnapshot => ({
  document: emptySpark(),
  loaded: false,
  loading: false,
  dirty: false,
  saving: false,
  error: null,
  blocked: false,
})
const errorMessage = (error: unknown) =>
  error instanceof SyntaxError
    ? '灵感文件内容损坏，请修复文件后重新读取'
    : error instanceof Error
      ? error.message
      : error && typeof error === 'object' && 'message' in error
        ? String(error.message)
        : '灵感读写失败'
/** Independent workspace session; mirrors the established serial JSON save contract. */
export class SparkSession {
  private readonly repository: SparkRepository
  private snapshot = fresh()
  private readonly listeners = new Set<() => void>()
  private composing = false
  setComposing(value: boolean): void {
    this.composing = value
    clearTimeout(this.timer)
    if (!value && this.snapshot.dirty) this.timer = setTimeout(() => void this.flush(), 800)
  }
  private revision: string | null = null
  private epoch = 0
  private version = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private loadTask: Promise<void> | null = null
  private saveTask: Promise<boolean> | null = null
  constructor(repository: SparkRepository) {
    this.repository = repository
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  getSnapshot = () => this.snapshot
  private publish(patch: Partial<SparkSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch }
    for (const fn of this.listeners) fn()
  }
  async ensureLoaded(): Promise<void> {
    while (!this.snapshot.loaded) await this.reload()
  }
  reload(): Promise<void> {
    if (this.saveTask) return Promise.reject(new Error('请等待灵感保存完成'))
    if (this.loadTask) return this.loadTask
    clearTimeout(this.timer)
    const epoch = this.epoch
    this.publish({ loading: true })
    const task = Promise.resolve().then(async () => {
      try {
        const file = await this.repository.read(),
          document = file ? decodeSpark(JSON.parse(file.json)) : emptySpark()
        if (epoch !== this.epoch) return
        this.revision = file?.revision ?? null
        this.version++
        this.publish({
          document,
          loaded: true,
          loading: false,
          dirty: false,
          blocked: false,
          error: null,
        })
      } catch (error) {
        if (epoch === this.epoch)
          this.publish({ loaded: true, loading: false, blocked: true, error: errorMessage(error) })
      } finally {
        if (epoch === this.epoch) this.loadTask = null
      }
    })
    this.loadTask = task
    return task
  }
  private change(document: SparkDocument) {
    if (!this.snapshot.loaded || this.snapshot.blocked || this.snapshot.loading)
      throw new Error('请先处理灵感读取错误')
    const validated = decodeSpark(document)
    this.version++
    this.publish({ document: validated, dirty: true, error: null })
    clearTimeout(this.timer)
    if (!this.composing) this.timer = setTimeout(() => void this.flush(), 800)
  }
  add(): string {
    const id = crypto.randomUUID(),
      now = new Date().toISOString()
    const properties = [
      ['日期', todayDate().toString()],
      ['分类', ''],
      ['重要度', '普通'],
    ].map(([name, value]) => ({ id: crypto.randomUUID(), name: name!, value: value! }))
    this.change({
      ...this.snapshot.document,
      notes: [
        { id, title: '', body: '', properties, createdAt: now, updatedAt: now },
        ...this.snapshot.document.notes,
      ],
    })
    return id
  }
  edit(id: string, patch: Partial<Pick<SparkNote, 'title' | 'body' | 'properties'>>): void {
    if (!this.snapshot.document.notes.some((n) => n.id === id)) throw Error('灵感已不存在')
    this.change({
      ...this.snapshot.document,
      notes: this.snapshot.document.notes.map((n) =>
        n.id === id ? { ...n, ...patch, updatedAt: new Date().toISOString() } : n,
      ),
    })
  }
  remove(id: string): void {
    this.change({
      ...this.snapshot.document,
      notes: this.snapshot.document.notes.filter((n) => n.id !== id),
    })
  }
  flush(force = false): Promise<boolean> {
    clearTimeout(this.timer)
    if (this.composing) {
      this.publish({ error: '请先完成灵感输入法选词' })
      return Promise.resolve(false)
    }
    if (this.saveTask) return force ? this.saveTask.then(() => this.flush(true)) : this.saveTask
    if (!this.snapshot.dirty) return Promise.resolve(true)
    if (this.snapshot.blocked) return Promise.resolve(false)
    const epoch = this.epoch
    const task = Promise.resolve().then(async () => {
      this.publish({ saving: true })
      try {
        do {
          const version = this.version,
            json = JSON.stringify(this.snapshot.document, null, 2) + '\n'
          const saved = await this.repository.save(json, this.revision, force)
          if (epoch !== this.epoch) return false
          this.revision = saved.revision
          this.publish({ dirty: version !== this.version, error: null })
        } while (this.snapshot.dirty && !this.composing)
        return !this.snapshot.dirty
      } catch (error) {
        if (epoch === this.epoch) this.publish({ error: errorMessage(error) })
        return false
      } finally {
        if (epoch === this.epoch) {
          this.saveTask = null
          this.publish({ saving: false })
        }
      }
    })
    this.saveTask = task
    return task
  }
  async checkExternalChange(): Promise<void> {
    if (!this.snapshot.loaded || this.snapshot.loading || this.saveTask) return
    const epoch = this.epoch
    try {
      const file = await this.repository.read()
      if (
        epoch !== this.epoch ||
        file?.revision === this.revision ||
        (!file && this.revision === null)
      )
        return
      if (this.snapshot.dirty) this.publish({ error: '灵感文件已被外部修改，请重新载入或覆盖保存' })
      else await this.reload()
    } catch (error) {
      if (epoch === this.epoch) this.publish({ error: errorMessage(error) })
    }
  }
  reset(): void {
    this.composing = false
    clearTimeout(this.timer)
    this.epoch++
    this.version = 0
    this.revision = null
    this.loadTask = null
    this.saveTask = null
    this.publish(fresh())
  }
}
