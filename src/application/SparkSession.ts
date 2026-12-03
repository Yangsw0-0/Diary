import {
  decodeSpark,
  emptySpark,
  type SparkDocument,
  type SparkNote,
  type SparkDefinition,
  type SparkProperty,
} from '@/domain/Spark'
import type { SparkRepository } from '@/domain/SparkRepository'
import { propertyKey } from '@/domain/Spark'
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
    const properties = this.snapshot.document.defaultDefinitionIds.map((definitionId) => {
      const d = this.snapshot.document.definitions.find((x) => x.id === definitionId)!
      return {
        id: crypto.randomUUID(),
        definitionId,
        name: d.name,
        type: d.type,
        options: d.options,
        value: '',
      }
    })
    this.change({
      ...this.snapshot.document,
      notes: [
        { id, title: '', body: '', properties, colorSlot: 0, createdAt: now, updatedAt: now },
        ...this.snapshot.document.notes,
      ],
    })
    return id
  }
  edit(
    id: string,
    patch: Partial<Pick<SparkNote, 'title' | 'body' | 'properties' | 'colorSlot'>>,
  ): void {
    const current = this.snapshot.document.notes.find((n) => n.id === id)
    if (!current) throw Error('灵感已不存在')
    const structureChanged =
      patch.properties &&
      (patch.properties.length !== current.properties.length ||
        patch.properties.some(
          (p, i) =>
            p.definitionId !== current.properties[i]?.definitionId ||
            p.type !== current.properties[i]?.type,
        ))
    this.change({
      ...this.snapshot.document,
      ...(patch.properties && structureChanged
        ? {
            defaultDefinitionIds: patch.properties
              .filter(
                (p) =>
                  !this.snapshot.document.definitions.find((d) => d.id === p.definitionId)
                    ?.archived,
              )
              .map((p) => p.definitionId),
          }
        : {}),
      notes: this.snapshot.document.notes.map((n) =>
        n.id === id ? { ...n, ...patch, updatedAt: new Date().toISOString() } : n,
      ),
    })
  }
  define(input: Omit<SparkDefinition, 'id' | 'archived'>): string {
    const id = crypto.randomUUID()
    this.change({
      ...this.snapshot.document,
      definitions: [...this.snapshot.document.definitions, { ...input, id, archived: false }],
    })
    return id
  }
  updateDefinition(
    id: string,
    patch: Partial<Pick<SparkDefinition, 'name' | 'type' | 'options'>>,
  ): void {
    const d = this.snapshot.document.definitions.find((x) => x.id === id)
    if (!d || d.archived) throw Error('属性定义不存在或已停用')
    const next = { ...d, ...(patch.type && patch.type !== d.type ? { options: [] } : {}), ...patch }
    this.change({
      ...this.snapshot.document,
      definitions: this.snapshot.document.definitions.map((x) => (x.id === id ? next : x)),
      notes: this.snapshot.document.notes.map((n) => ({
        ...n,
        properties: n.properties.map((p) =>
          p.definitionId === id
            ? { ...p, name: next.name, type: next.type, options: next.options }
            : p,
        ),
      })),
    })
  }
  configureDefinition(
    id: string | null,
    input: Omit<SparkDefinition, 'id' | 'archived'>,
    includeDefault: boolean,
  ): string {
    const doc = this.snapshot.document,
      key = id ?? crypto.randomUUID()
    const previous = id ? doc.definitions.find((d) => d.id === id) : null
    if (id && (!previous || previous.archived)) throw Error('此属性已停用或不存在，请重新打开')
    const next: SparkDefinition = { ...input, id: key, archived: false }
    const defaults = doc.defaultDefinitionIds.filter((x) => x !== key)
    const defaultDefinitionIds = includeDefault
      ? doc.defaultDefinitionIds.includes(key)
        ? doc.defaultDefinitionIds
        : [...defaults, key]
      : defaults
    this.change({
      ...doc,
      definitions: id
        ? doc.definitions.map((d) => (d.id === key ? next : d))
        : [...doc.definitions, next],
      defaultDefinitionIds,
      notes: doc.notes.map((n) => ({
        ...n,
        properties: n.properties.map((p) =>
          p.definitionId === key
            ? { ...p, name: next.name, type: next.type, options: next.options }
            : p,
        ),
      })),
    })
    return key
  }
  setDefault(id: string, enabled: boolean): void {
    const defaults = this.snapshot.document.defaultDefinitionIds.filter((x) => x !== id)
    this.change({
      ...this.snapshot.document,
      defaultDefinitionIds: enabled ? [...defaults, id] : defaults,
    })
  }
  archiveDefinition(id: string): void {
    this.change({
      ...this.snapshot.document,
      definitions: this.snapshot.document.definitions.map((d) =>
        d.id === id ? { ...d, archived: true } : d,
      ),
      defaultDefinitionIds: this.snapshot.document.defaultDefinitionIds.filter((x) => x !== id),
    })
  }
  attach(noteId: string, definitionId: string): void {
    const note = this.snapshot.document.notes.find((x) => x.id === noteId),
      d = this.snapshot.document.definitions.find((x) => x.id === definitionId && !x.archived)
    if (!note || !d || note.properties.some((p) => p.definitionId === definitionId))
      throw Error('无法添加这个属性')
    this.edit(noteId, {
      properties: [
        ...note.properties,
        {
          id: crypto.randomUUID(),
          definitionId,
          name: d.name,
          type: d.type,
          options: d.options,
          value: '',
        },
      ],
    })
  }
  preserveAsText(noteId: string, property: SparkProperty): void {
    const document = this.snapshot.document,
      note = document.notes.find((x) => x.id === noteId)
    if (!note) return
    let number = 1,
      name: string
    do {
      name = Array.from(property.name).slice(0, 28).join('') + '（原值' + number++ + '）'
    } while (document.definitions.some((d) => propertyKey(d.name) === propertyKey(name)))
    const definition: SparkDefinition = {
      id: crypto.randomUUID(),
      name,
      type: 'text',
      options: [],
      archived: false,
    }
    const properties = note.properties.map((p) =>
      p.id === property.id
        ? { ...p, definitionId: definition.id, name, type: 'text' as const, options: [] }
        : p,
    )
    this.change({
      ...document,
      definitions: [...document.definitions, definition],
      notes: document.notes.map((n) => (n.id === noteId ? { ...n, properties } : n)),
      defaultDefinitionIds: properties
        .filter((p) => !document.definitions.find((d) => d.id === p.definitionId)?.archived)
        .map((p) => p.definitionId),
    })
  }
  async removeAndSave(id: string): Promise<boolean> {
    const index = this.snapshot.document.notes.findIndex((n) => n.id === id),
      note = this.snapshot.document.notes[index]
    if (!note) return false
    const epoch = this.epoch
    this.remove(id)
    if (await this.flush()) return true
    if (epoch === this.epoch && !this.snapshot.document.notes.some((n) => n.id === id)) {
      const error = this.snapshot.error,
        notes = [...this.snapshot.document.notes]
      notes.splice(Math.min(index, notes.length), 0, note)
      this.change({ ...this.snapshot.document, notes })
      clearTimeout(this.timer)
      this.publish({ error: '删除未保存，便签已恢复。' + (error ?? '请重试保存') })
    }
    return false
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
