export interface SparkProperty {
  readonly id: string
  readonly name: string
  readonly value: string
}
export interface SparkNote {
  readonly id: string
  readonly title: string
  readonly body: string
  readonly properties: readonly SparkProperty[]
  readonly createdAt: string
  readonly updatedAt: string
}
export interface SparkDocument {
  readonly version: 1
  readonly notes: readonly SparkNote[]
}
export const emptySpark = (): SparkDocument => ({ version: 1, notes: [] })
export const propertyKey = (name: string) => name.trim().normalize('NFC').toLowerCase()
export function decodeSpark(value: unknown): SparkDocument {
  const object = (v: unknown): Record<string, unknown> => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('灵感文件结构损坏')
    return v as Record<string, unknown>
  }
  const text = (v: unknown, limit: number) => {
    if (typeof v !== 'string' || (v.length > limit && Array.from(v).length > limit))
      throw Error('灵感字段类型无效或过长')
    return v
  }
  const doc = object(value),
    ids = new Set<string>()
  const id = (v: unknown) => {
    const key = text(v, 128)
    if (!key.trim() || ids.has(key)) throw Error('灵感ID为空或重复')
    ids.add(key)
    return key
  }
  if (doc.version !== 1) throw Error('灵感文件版本不受支持')
  if (!Array.isArray(doc.notes) || doc.notes.length > 1000) throw Error('灵感最多1000条')
  return {
    version: 1,
    notes: doc.notes.map((raw) => {
      const note = object(raw),
        names = new Set<string>()
      if (!Array.isArray(note.properties) || note.properties.length > 24)
        throw Error('每条灵感最多24个属性')
      return {
        id: id(note.id),
        title: text(note.title, 200),
        body: text(note.body, 200000),
        createdAt: text(note.createdAt, 64),
        updatedAt: text(note.updatedAt, 64),
        properties: note.properties.map((rawProperty) => {
          const p = object(rawProperty),
            name = text(p.name, 40).trim(),
            key = propertyKey(name)
          if (!key || names.has(key)) throw Error('属性名称不能为空或重复')
          names.add(key)
          return { id: id(p.id), name, value: text(p.value, 500) }
        }),
      }
    }),
  }
}
