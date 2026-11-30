export const sparkTypes = ['text', 'date', 'list', 'color'] as const
export type SparkPropertyType = (typeof sparkTypes)[number]
export interface SparkDefinition {
  readonly id: string
  readonly name: string
  readonly type: SparkPropertyType
  readonly options: readonly string[]
  readonly archived: boolean
}
export interface SparkProperty {
  readonly id: string
  readonly definitionId: string
  readonly name: string
  readonly type: SparkPropertyType
  readonly options: readonly string[]
  readonly value: string
}
export interface SparkNote {
  readonly id: string
  readonly title: string
  readonly body: string
  readonly properties: readonly SparkProperty[]
  readonly colorSlot: number
  readonly createdAt: string
  readonly updatedAt: string
}
export interface SparkDocument {
  readonly version: 2
  readonly definitions: readonly SparkDefinition[]
  readonly defaultDefinitionIds: readonly string[]
  readonly notes: readonly SparkNote[]
}
export const propertyKey = (name: string) => name.trim().normalize('NFC').toLowerCase()
export const emptySpark = (): SparkDocument => ({
  version: 2,
  definitions: ['日期', '分类', '重要度'].map((name, i) => ({
    id: `default-${i}`,
    name,
    type: i === 0 ? 'date' : 'text',
    options: [],
    archived: false,
  })),
  defaultDefinitionIds: ['default-0', 'default-1', 'default-2'],
  notes: [],
})
export function validPropertyValue(
  property: Pick<SparkProperty, 'type' | 'value' | 'options'>,
): boolean {
  const { type, value, options } = property
  if (!value) return true
  if (type === 'text') return true
  if (type === 'list') return options.includes(value)
  if (type === 'color')
    return (
      /^#[\da-f]{6}$/i.test(value) &&
      (!options.length || options.some((x) => x.toLowerCase() === value.toLowerCase()))
    )
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}
const object = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('灵感文件结构损坏')
  return v as Record<string, unknown>
}
const text = (v: unknown, limit: number): string => {
  if (typeof v !== 'string' || (v.length > limit && Array.from(v).length > limit))
    throw Error('灵感字段类型无效或过长')
  return v
}
const array = (v: unknown, limit: number): unknown[] => {
  if (!Array.isArray(v) || v.length > limit) throw Error('灵感数据数量无效或超限')
  return v
}
/** Migration is in memory only; source bytes/revision stay untouched until an edit is saved. */
function migrateV1(doc: Record<string, unknown>): unknown {
  const definitions: SparkDefinition[] = [],
    byName = new Map<string, SparkDefinition>()
  const used = new Set<string>()
  for (const raw of array(doc.notes, 1000)) {
    const n = object(raw)
    used.add(String(n.id))
    for (const p of array(n.properties, 24)) used.add(String(object(p).id))
  }
  let next = 0
  const notes = array(doc.notes, 1000).map((raw) => {
    const n = object(raw)
    return {
      ...n,
      colorSlot: 0,
      updatedAt: n.updatedAt,
      properties: array(n.properties, 24).map((rawP) => {
        const p = object(rawP),
          name = text(p.name, 40).trim(),
          key = propertyKey(name)
        let definition = byName.get(key)
        if (!definition) {
          let id: string
          do {
            id = `migration-definition-${next++}`
          } while (used.has(id))
          used.add(id)
          definition = { id, name, type: 'text', options: [], archived: false }
          definitions.push(definition)
          byName.set(key, definition)
        }
        return { ...p, name, definitionId: definition.id, type: 'text', options: [] }
      }),
    }
  })
  const latest = [...notes].sort((a, b) =>
    String(b.updatedAt).localeCompare(String(a.updatedAt)),
  )[0]
  if (!notes.length) return emptySpark()
  return {
    version: 2,
    definitions,
    defaultDefinitionIds: latest?.properties.map((p) => p.definitionId) ?? [],
    notes,
  }
}
export function decodeSpark(value: unknown): SparkDocument {
  let doc = object(value)
  if (doc.version === 1) doc = object(migrateV1(doc))
  if (doc.version !== 2) throw Error('灵感文件版本不受支持')
  const ids = new Set<string>(),
    names = new Set<string>()
  const id = (v: unknown) => {
    const key = text(v, 128)
    if (!key.trim() || ids.has(key)) throw Error('灵感ID为空或重复')
    ids.add(key)
    return key
  }
  const kind = (v: unknown): SparkPropertyType => {
    if (!sparkTypes.includes(v as SparkPropertyType)) throw Error('属性类型不受支持')
    return v as SparkPropertyType
  }
  const options = (v: unknown) => {
    const values = array(v, 100).map((x) => text(x, 500))
    if (values.some((x) => !x.trim()) || new Set(values.map(propertyKey)).size !== values.length)
      throw Error('候选项为空或重复')
    return values
  }
  const definitions = array(doc.definitions, 24000).map((raw) => {
    const d = object(raw),
      name = text(d.name, 40).trim(),
      key = propertyKey(name)
    if (!key || names.has(key) || typeof d.archived !== 'boolean')
      throw Error('属性定义名称为空、重复或状态无效')
    names.add(key)
    const type = kind(d.type),
      values = options(d.options)
    if (type === 'color' && values.some((v) => !/^#[\da-f]{6}$/i.test(v)))
      throw Error('颜色候选项必须为 #RRGGBB')
    return {
      id: id(d.id),
      name,
      type,
      options: values,
      archived: d.archived,
    }
  })
  const definitionsById = new Map(definitions.map((d) => [d.id, d]))
  const defaultDefinitionIds = array(doc.defaultDefinitionIds, 24).map((x) => text(x, 128))
  if (
    new Set(defaultDefinitionIds).size !== defaultDefinitionIds.length ||
    defaultDefinitionIds.some((x) => !definitionsById.has(x) || definitionsById.get(x)!.archived)
  )
    throw Error('默认属性结构无效')
  const notes = array(doc.notes, 1000).map((raw) => {
    const n = object(raw),
      keys = new Set<string>(),
      refs = new Set<string>()
    const properties = array(n.properties, 24).map((rawP) => {
      const p = object(rawP),
        name = text(p.name, 40).trim(),
        key = propertyKey(name),
        definitionId = text(p.definitionId, 128)
      if (!key || keys.has(key) || refs.has(definitionId) || !definitionsById.has(definitionId))
        throw Error('属性名称重复或定义关联无效')
      keys.add(key)
      refs.add(definitionId)
      const type = kind(p.type),
        values = options(p.options)
      if (type === 'color' && values.some((v) => !/^#[\da-f]{6}$/i.test(v)))
        throw Error('颜色候选项必须为 #RRGGBB')
      return {
        id: id(p.id),
        definitionId,
        name,
        type,
        options: values,
        value: text(p.value, 500),
      }
    })
    if (!Number.isInteger(n.colorSlot) || Number(n.colorSlot) < 0 || Number(n.colorSlot) > 5)
      throw Error('便签背景槽位无效')
    return {
      id: id(n.id),
      title: text(n.title, 200),
      body: text(n.body, 200000),
      colorSlot: Number(n.colorSlot),
      createdAt: text(n.createdAt, 64),
      updatedAt: text(n.updatedAt, 64),
      properties,
    }
  })
  return { version: 2, definitions, defaultDefinitionIds, notes }
}
