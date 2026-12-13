import { useState } from 'react'
import { Book, Film, Gamepad2, Heart, MapPin, Shapes, Tv } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import {
  fieldTypes,
  icons,
  newCategory,
  phases,
  phaseNames,
  providers,
  views,
  type Category,
  type Field,
  type Footprint,
} from '@/domain/Footprints'

export const categoryIcons = {
  film: Film,
  tv: Tv,
  book: Book,
  gamepad: Gamepad2,
  map: MapPin,
  shapes: Shapes,
  heart: Heart,
}
const iconNames = {
  film: '电影',
  tv: '电视',
  book: '书籍',
  gamepad: '游戏',
  map: '地点',
  shapes: '图形',
  heart: '喜爱',
}

export function FootprintCategories({
  categories,
  items,
  onChange,
  close,
}: {
  categories: Category[]
  items: Footprint[]
  onChange: (update: (categories: Category[]) => Category[]) => void
  close: () => void
}) {
  const [draft, setDraft] = useState<Category | null>(null)
  const [field, setField] = useState<Field | null>(null)
  const [error, setError] = useState('')
  const affected = draft ? items.filter((i) => i.category === draft.id).length : 0
  function move(index: number, delta: number) {
    onChange((list) => {
      const next = [...list]
      const [item] = next.splice(index, 1)
      if (item) next.splice(index + delta, 0, item)
      return next
    })
  }
  function apply() {
    if (!draft) return
    const name = draft.name.trim()
    if (!name || categories.some((c) => c.id !== draft.id && c.name === name)) {
      setError('分类名称必须填写且不能重复')
      return
    }
    if (phases.some((phase) => !draft.status[phase].trim())) {
      setError('请为四种状态填写名称')
      return
    }
    onChange((list) =>
      list.some((c) => c.id === draft.id)
        ? list.map((c) => (c.id === draft.id ? { ...draft, name } : c))
        : [...list, { ...draft, name }],
    )
    setDraft(null)
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && close()}
      title="足迹分类"
      description="排序、修改模板或归档。归档保留该分类的条目和历史值。"
    >
      {!draft ? (
        <>
          <Button
            size="sm"
            onClick={() => {
              setError('')
              setDraft(newCategory(''))
            }}
          >
            新增分类
          </Button>
          <ul className="foot-config-list">
            {categories.map((c, index) => {
              const Icon = categoryIcons[c.icon]
              return (
                <li key={c.id}>
                  <Icon aria-hidden="true" />
                  <span>
                    {c.name}
                    {c.archived ? ' · 已归档' : ''}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={index === 0}
                    aria-label={`上移 ${c.name}`}
                    onClick={() => move(index, -1)}
                  >
                    ↑
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={index === categories.length - 1}
                    aria-label={`下移 ${c.name}`}
                    onClick={() => move(index, 1)}
                  >
                    ↓
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setError('')
                      setDraft(c)
                    }}
                  >
                    编辑
                  </Button>
                </li>
              )
            })}
          </ul>
        </>
      ) : (
        <div className="journal-form">
          <div className="journal-tools">
            <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>
              返回分类
            </Button>
            <strong>{draft.name || '新增分类'}</strong>
          </div>
          <label>
            名称
            <input
              value={draft.name}
              maxLength={40}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <div className="journal-tools">
            <label>
              图标
              <select
                value={draft.icon}
                onChange={(e) => setDraft({ ...draft, icon: e.target.value as Category['icon'] })}
              >
                {icons.map((icon) => (
                  <option key={icon} value={icon}>
                    {iconNames[icon]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              颜色
              <input
                type="color"
                value={draft.color}
                onChange={(e) => setDraft({ ...draft, color: e.target.value })}
              />
            </label>
          </div>
          <div className="journal-tools">
            <label>
              默认视图
              <select
                value={draft.view ?? ''}
                onChange={(e) =>
                  setDraft({ ...draft, view: (e.target.value || null) as Category['view'] })
                }
              >
                <option value="">跟随当前视图</option>
                {Object.entries(views).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              联网搜索来源
              <select
                value={draft.provider ?? ''}
                onChange={(e) =>
                  setDraft({ ...draft, provider: (e.target.value || null) as Category['provider'] })
                }
              >
                <option value="">手动录入</option>
                {Object.entries(providers).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <fieldset className="journal-form">
            <legend>状态名称</legend>
            <div className="journal-tools">
              {phases.map((phase) => (
                <label key={phase}>
                  {phaseNames[phase]}
                  <input
                    value={draft.status[phase]}
                    maxLength={24}
                    onChange={(e) =>
                      setDraft({ ...draft, status: { ...draft.status, [phase]: e.target.value } })
                    }
                  />
                </label>
              ))}
            </div>
          </fieldset>
          <div className="journal-tools">
            <strong>默认字段</strong>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setField({
                  id: crypto.randomUUID(),
                  name: '',
                  type: '文本',
                  options: [],
                  archived: false,
                })
              }
            >
              新增字段
            </Button>
          </div>
          <ul className="foot-config-list">
            {draft.fields.map((f) => (
              <li key={f.id}>
                <span>
                  {f.name} · {f.type}
                  {f.archived ? ' · 已归档' : ''}
                </span>
                <Button size="sm" variant="ghost" onClick={() => setField(f)}>
                  编辑
                </Button>
              </li>
            ))}
          </ul>
          <label className="journal-check">
            <input
              type="checkbox"
              checked={draft.archived}
              onChange={(e) => setDraft({ ...draft, archived: e.target.checked })}
            />
            归档分类
          </label>
          <p className="journal-muted">
            当前分类有 {affected} 个对象。改名、换类型和归档会保留已填写值。
          </p>
          {error && <p role="alert">{error}</p>}
          <Button onClick={apply}>应用分类设置</Button>
          {field && (
            <FieldDialog
              field={field}
              onClose={() => setField(null)}
              impact={
                items.filter((i) => i.fields.some((v) => v.field.id === field.id && v.value)).length
              }
              onSave={(next) => {
                setDraft({
                  ...draft,
                  fields: draft.fields.some((f) => f.id === next.id)
                    ? draft.fields.map((f) => (f.id === next.id ? next : f))
                    : [...draft.fields, next],
                })
                setField(null)
              }}
            />
          )}
        </div>
      )}
    </Dialog>
  )
}
export function FieldDialog({
  field,
  impact,
  onSave,
  onClose,
}: {
  field: Field
  impact: number
  onSave: (f: Field) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState(field)
  const [options, setOptions] = useState(field.options.join('\n'))
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="属性字段"
      description={`已有 ${impact} 个对象填写该字段。保留原值和字段定义，之后可在对应对象中迁移。`}
      footer={
        <Button
          disabled={!draft.name.trim()}
          onClick={() =>
            onSave({
              ...draft,
              name: draft.name.trim(),
              options: [
                ...new Set(
                  options
                    .split('\n')
                    .map((v) => v.trim())
                    .filter(Boolean),
                ),
              ],
            })
          }
        >
          应用字段
        </Button>
      }
    >
      <div className="journal-form">
        <label>
          字段名称
          <input
            value={draft.name}
            maxLength={40}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </label>
        <label>
          字段类型
          <select
            value={draft.type}
            onChange={(e) => setDraft({ ...draft, type: e.target.value as Field['type'] })}
          >
            {fieldTypes.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </label>
        {['单选', '多选'].includes(draft.type) && (
          <label>
            候选值（每行一项）
            <textarea rows={4} value={options} onChange={(e) => setOptions(e.target.value)} />
          </label>
        )}
        <label className="journal-check">
          <input
            type="checkbox"
            checked={draft.archived}
            onChange={(e) => setDraft({ ...draft, archived: e.target.checked })}
          />
          归档字段
        </label>
      </div>
    </Dialog>
  )
}
