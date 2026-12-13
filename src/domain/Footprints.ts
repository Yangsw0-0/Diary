export const phases = ['planned', 'active', 'done', 'paused'] as const
export type Phase = (typeof phases)[number]
export const phaseNames: Record<Phase, string> = {
  planned: '计划中',
  active: '进行中',
  done: '已完成',
  paused: '已搁置',
}
export const fieldTypes = [
  '文本',
  '数值',
  '日期',
  '单选',
  '多选',
  '评分',
  '布尔',
  '颜色',
  '链接',
] as const
export type FieldType = (typeof fieldTypes)[number]
export type View = 'sphere' | 'posters' | 'timeline' | 'table'
export const views: Record<View, string> = {
  sphere: '星球',
  posters: '海报墙',
  timeline: '时间轴',
  table: '列表',
}
export type Provider = 'movie' | 'anime' | 'book' | 'game' | 'place'
export const providers: Record<Provider, string> = {
  movie: 'TMDB',
  anime: 'AniList',
  book: 'Open Library',
  game: 'Apple 软件搜索',
  place: 'Open-Meteo / GeoNames',
}
export const icons = ['film', 'tv', 'book', 'gamepad', 'map', 'shapes', 'heart'] as const

export interface Field {
  id: string
  name: string
  type: FieldType
  options: string[]
  archived: boolean
}
export interface FieldValue {
  field: Field
  value: string
  previous?: string[]
}
export interface Category {
  id: string
  name: string
  icon: (typeof icons)[number]
  color: string
  archived: boolean
  status: Record<Phase, string>
  fields: Field[]
  view: View | null
  provider: Provider | null
}
export interface Anchor {
  quote: string
  before: string
  after: string
  from: number
  to: number
  revision: string
  repeated?: boolean
}
export interface Related {
  id: string
  type: 'diary' | 'spark' | 'node'
  target: string
  label: string
  anchor?: Anchor
  diaryId?: string
}
export interface Experience {
  id: string
  date: string
  notes: string
  image: string
  links: Related[]
}
export interface Citation {
  provider: string
  city?: { id: string; name: string }
  url: string
  year: string
  detail: string
  rating: string
}
export interface Footprint {
  id: string
  name: string
  category: string | null
  cover: string
  color: string
  phase: Phase
  favorite: boolean
  rating: number | null
  review: string
  fields: FieldValue[]
  experiences: Experience[]
  links: Related[]
  source: Citation | null
  createdAt: string
  updatedAt: string
}
export interface Footprints {
  version: 1
  categories: Category[]
  items: Footprint[]
}

export function newCategory(name: string, seed?: Partial<Category>): Category {
  return {
    id: crypto.randomUUID(),
    name,
    icon: 'shapes',
    color: '#64748b',
    archived: false,
    status: { planned: '想体验', active: '体验中', done: '已体验', paused: '搁置' },
    fields: [],
    view: null,
    provider: null,
    ...seed,
  }
}
export function emptyFootprints(): Footprints {
  const seed = (
    id: Provider,
    name: string,
    icon: Category['icon'],
    color: string,
    labels: string[],
  ) =>
    newCategory(name, {
      id,
      icon,
      color,
      provider: id,
      status: { planned: labels[0]!, active: labels[1]!, done: labels[2]!, paused: '搁置' },
    })
  return {
    version: 1,
    items: [],
    categories: [
      seed('movie', '电影', 'film', '#b76a77', ['想看', '在看', '看完']),
      seed('anime', '动漫', 'tv', '#8876b5', ['想看', '在看', '看完']),
      seed('book', '书籍', 'book', '#a88049', ['想读', '在读', '读完']),
      seed('game', '游戏', 'gamepad', '#548474', ['想玩', '在玩', '玩过']),
      seed('place', '地点', 'map', '#5a80a8', ['想去', '在途中', '去过']),
    ],
  }
}
export function newFootprint(name: string, category: string | null): Footprint {
  const timestamp = new Date().toISOString()
  return {
    id: crypto.randomUUID(),
    name: name.trim(),
    category,
    color: '',
    cover: '',
    phase: 'planned',
    favorite: false,
    rating: null,
    review: '',
    fields: [],
    experiences: [],
    links: [],
    source: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
}
export function newExperience(): Experience {
  return { id: crypto.randomUUID(), date: '', notes: '', image: '', links: [] }
}
export function validExperienceDate(date: string): boolean {
  if (!date) return true
  if (!/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(date)) return false
  const year = Number(date.slice(0, 4))
  const month = Number(date.slice(5, 7))
  const day = Number(date.slice(8, 10))
  if (year < 1 || (date.length >= 7 && (month < 1 || month > 12))) return false
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  return (
    date.length < 10 ||
    (day > 0 && day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!)
  )
}
export function validFieldValue(field: Field, value: string): boolean {
  if (!value) return true
  switch (field.type) {
    case '数值':
      return Number.isFinite(Number(value))
    case '评分':
      return Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 10
    case '日期':
      return validExperienceDate(value)
    case '颜色':
      return /^#[0-9a-f]{6}$/i.test(value)
    case '布尔':
      return ['true', 'false'].includes(value)
    case '链接':
      try {
        return ['http:', 'https:'].includes(new URL(value).protocol)
      } catch {
        return false
      }
    case '单选':
      return field.options.includes(value)
    case '多选':
      return value.split('\n').every((v) => field.options.includes(v))
    default:
      return true
  }
}
type RecordValue = Record<string, unknown>
export const record = (v: unknown): v is RecordValue =>
  !!v && typeof v === 'object' && !Array.isArray(v)
export const string = (v: unknown): v is string => typeof v === 'string'
const strings = (value: RecordValue, keys: string[]) => keys.every((key) => string(value[key]))
export const listOf = (v: unknown, predicate: (v: unknown) => boolean) =>
  Array.isArray(v) && v.every(predicate)
export const unique = (v: unknown, predicate: (v: unknown) => boolean) =>
  Array.isArray(v) &&
  v.every((item) => record(item) && string(item.id) && item.id.length > 0 && predicate(item)) &&
  new Set(v.map((item) => item.id)).size === v.length

export function validAnchor(v: unknown): v is Anchor {
  return (
    record(v) &&
    strings(v, ['quote', 'before', 'after', 'revision']) &&
    Number.isInteger(v.from) &&
    Number.isInteger(v.to) &&
    Number(v.from) >= 0 &&
    Number(v.to) > Number(v.from) &&
    String(v.quote).length > 0 &&
    (v.repeated === undefined || typeof v.repeated === 'boolean')
  )
}
const link = (v: unknown) =>
  record(v) &&
  strings(v, ['type', 'target', 'label']) &&
  ['diary', 'spark', 'node'].includes(String(v.type)) &&
  (v.anchor === undefined || validAnchor(v.anchor)) &&
  (v.diaryId === undefined || string(v.diaryId))
const field = (v: unknown) =>
  record(v) &&
  strings(v, ['id', 'name', 'type']) &&
  fieldTypes.some((type) => type === v.type) &&
  listOf(v.options, string) &&
  typeof v.archived === 'boolean'
const fieldValue = (v: unknown) =>
  record(v) &&
  field(v.field) &&
  string(v.value) &&
  (v.previous === undefined || listOf(v.previous, string))
const category = (v: unknown) =>
  record(v) &&
  strings(v, ['name', 'icon', 'color']) &&
  icons.some((icon) => icon === v.icon) &&
  typeof v.archived === 'boolean' &&
  record(v.status) &&
  strings(v.status, [...phases]) &&
  unique(v.fields, field) &&
  (v.view === null || Object.hasOwn(views, String(v.view))) &&
  (v.provider === null || Object.hasOwn(providers, String(v.provider)))
const experience = (v: unknown) =>
  record(v) &&
  strings(v, ['date', 'notes', 'image']) &&
  validExperienceDate(String(v.date)) &&
  unique(v.links, link)
const item = (v: unknown) =>
  record(v) &&
  strings(v, ['name', 'cover', 'color', 'review', 'createdAt', 'updatedAt']) &&
  String(v.name).trim().length > 0 &&
  (v.category === null || string(v.category)) &&
  phases.some((phase) => phase === v.phase) &&
  typeof v.favorite === 'boolean' &&
  (v.rating === null || (typeof v.rating === 'number' && v.rating >= 0 && v.rating <= 10)) &&
  listOf(v.fields, fieldValue) &&
  unique(v.experiences, experience) &&
  unique(v.links, link) &&
  (v.source === null ||
    (record(v.source) &&
      strings(v.source, ['provider', 'url', 'year', 'detail', 'rating']) &&
      (v.source.city === undefined ||
        (record(v.source.city) && strings(v.source.city, ['id', 'name'])))))

export function decodeFootprints(v: unknown): Footprints {
  if (!record(v) || v.version !== 1 || !unique(v.categories, category) || !unique(v.items, item))
    throw new Error('足迹数据损坏或版本未知，磁盘内容已保留')
  return v as unknown as Footprints
}

export function resolveFields(item: Footprint, category?: Category): FieldValue[] {
  const available = (category?.fields ?? []).filter((field) => !field.archived)
  const result = item.fields.map((saved) => {
    const current = available.find((field) => field.id === saved.field.id)
    return current && current.type === saved.field.type && validFieldValue(current, saved.value)
      ? { ...saved, field: current }
      : saved
  })
  for (const field of available)
    if (!result.some((v) => v.field.id === field.id)) result.push({ field, value: '' })
  return result
}
