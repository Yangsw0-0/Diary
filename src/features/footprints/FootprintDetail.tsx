import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, Ellipsis, Heart, Maximize2, Minimize2, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ActionMenu } from '@/shared/ActionMenu'
import { useJournal } from '@/shared/JournalContext'
import { appMessage } from '@/infrastructure/SidecarGateway'
import { openExternalLink } from '@/infrastructure/openExternalLink'
import { saveImage } from '@/infrastructure/FootprintImages'
import {
  newExperience,
  phases,
  phaseNames,
  resolveFields,
  validExperienceDate,
  validFieldValue,
  type Category,
  type Experience,
  type Field,
  type FieldValue,
  type Footprint,
  type Phase,
} from '@/domain/Footprints'
import { EchoMarkdown } from '@/features/echoes/EchoMarkdown'
import { Cover } from './Cover'
import { FieldDialog } from './FootprintCategories'
import { FootprintLookup } from './FootprintLookup'
import { LinkPicker, LinkRows } from './RelatedContent'

interface Props {
  item: Footprint
  categories: Category[]
  detailExperience: string | null
  onChange: (update: (item: Footprint) => Footprint) => void
  close: () => void
  remove: () => void
  saving: boolean
  save: () => Promise<boolean>
}
export function FootprintDetail({
  item,
  categories,
  detailExperience,
  onChange,
  close,
  remove,
  saving,
  save,
}: Props) {
  const journal = useJournal()!
  const category = categories.find((c) => c.id === item.category)
  const panel = useRef<HTMLElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [name, setName] = useState(item.name)
  const [experience, setExperience] = useState<Experience | null>(null)
  const [field, setField] = useState<Field | null>(null)
  const [addLink, setAddLink] = useState<string | null>(null)
  const [lookup, setLookup] = useState(false)
  const [cover, setCover] = useState<string | null>(null)
  const [reviewPreview, setReviewPreview] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [error, setError] = useState('')
  const [importing, setImporting] = useState(false)
  const fields = resolveFields(item, category)
  useEffect(() => {
    if (!detailExperience) return
    const element = panel.current?.querySelector<HTMLElement>(
      `[data-experience="${CSS.escape(detailExperience)}"]`,
    )
    element?.scrollIntoView({ block: 'center' })
    element?.focus({ preventScroll: true })
  }, [detailExperience])
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        coverage() ||
        !panel.current?.getClientRects().length
      )
        return
      if (expanded) setExpanded(false)
      else void leave()
    }
    function coverage() {
      return !!(experience || field || addLink || lookup || cover || menu)
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  })
  async function leave() {
    if (importing) {
      setError('请等待图片导入结束')
      return
    }
    if (name.trim() && name.trim() !== item.name) applyName()
    if (await save()) close()
  }
  function applyName() {
    const next = name.trim()
    if (!next) {
      setName(item.name)
      return
    }
    if (next !== item.name) onChange((old) => ({ ...old, name: next }))
  }
  function changeExperience(id: string, update: (value: Experience) => Experience) {
    onChange((old) => ({
      ...old,
      experiences: old.experiences.map((e) => (e.id === id ? update(e) : e)),
    }))
  }
  function updateField(entry: FieldValue) {
    onChange((old) => {
      const values = old.fields.filter((v) => v.field.id !== entry.field.id)
      return { ...old, fields: [...values, entry] }
    })
  }
  async function image(file: File, id?: string) {
    if (importing) return
    setImporting(true)
    setError('')
    try {
      const reference = await saveImage(journal.root, file)
      if (id) setExperience((draft) => (draft?.id === id ? { ...draft, image: reference } : draft))
      else onChange((old) => ({ ...old, cover: reference }))
    } catch (reason) {
      setError(appMessage(reason))
    } finally {
      setImporting(false)
    }
  }
  return (
    <aside
      className={`foot-detail ${expanded ? 'expanded' : ''}`}
      aria-label="足迹详情"
      ref={panel}
    >
      <header className="journal-tools foot-detail-toolbar">
        <Button
          variant="ghost"
          size="icon"
          aria-label="返回足迹"
          disabled={saving}
          onClick={() => void leave()}
        >
          <ChevronLeft />
        </Button>
        <strong>{item.name}</strong>
        <Button
          variant="ghost"
          size="icon"
          aria-label={expanded ? '收起详情' : '展开详情'}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="更多操作"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            setMenu({ x: rect.left, y: rect.bottom })
          }}
        >
          <Ellipsis />
        </Button>
      </header>
      <div className="foot-detail-content journal-form">
        <div className="foot-detail-summary">
          <button
            type="button"
            className="foot-detail-cover"
            onClick={() => item.cover && setCover(item.cover)}
            aria-label={item.cover ? '查看完整封面' : '文字封面'}
          >
            <Cover root={journal.root} name={item.name} reference={item.cover} />
          </button>
          <div className="journal-form">
            <label>
              名称
              <input
                maxLength={200}
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={applyName}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
              />
            </label>
            <label>
              分类
              <select
                value={item.category ?? ''}
                onChange={(e) => {
                  const category = e.target.value || null
                  onChange((old) => ({ ...old, category }))
                }}
              >
                <option value="">未分类</option>
                {categories
                  .filter((c) => !c.archived || c.id === item.category)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            <div className="journal-tools">
              <label>
                状态
                <select
                  value={item.phase}
                  onChange={(e) => {
                    const phase = e.target.value as Phase
                    onChange((old) => ({ ...old, phase }))
                  }}
                >
                  {phases.map((phase) => (
                    <option key={phase} value={phase}>
                      {category?.status[phase] ?? phaseNames[phase]}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                variant={item.favorite ? 'secondary' : 'outline'}
                size="icon"
                aria-label="喜爱"
                aria-pressed={item.favorite}
                onClick={() => onChange((old) => ({ ...old, favorite: !old.favorite }))}
              >
                <Heart />
              </Button>
              <label>
                评分
                <input
                  aria-label="个人评分"
                  type="number"
                  min={0}
                  max={10}
                  step={0.5}
                  value={item.rating ?? ''}
                  onChange={(e) => {
                    const rating =
                      e.target.value === ''
                        ? null
                        : Math.min(10, Math.max(0, Number(e.target.value)))
                    onChange((old) => ({ ...old, rating }))
                  }}
                />
              </label>
            </div>
            <div className="journal-tools">
              <label>
                封面图片
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  disabled={importing}
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) void image(file)
                  }}
                />
              </label>
              {category?.provider && (
                <Button size="sm" variant="outline" onClick={() => setLookup(true)}>
                  联网补全
                </Button>
              )}
            </div>
          </div>
        </div>
        {item.source && (
          <div className="journal-tools journal-muted">
            <button
              type="button"
              className="journal-link"
              onClick={() =>
                void openExternalLink(item.source!.url).catch((reason) =>
                  setError(appMessage(reason)),
                )
              }
            >
              {item.source.provider}
            </button>
            {[
              item.source.year,
              item.source.detail,
              item.source.rating && `第三方评分 ${item.source.rating}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <section className="journal-form">
          <div className="journal-tools">
            <h3>自定义属性</h3>
            <Button
              size="sm"
              variant="ghost"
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
              添加本条字段
            </Button>
          </div>
          <label className="journal-check">
            星球自定义颜色
            <input
              type="color"
              value={item.color || '#64748b'}
              onChange={(e) => {
                const color = e.target.value
                onChange((old) => ({ ...old, color }))
              }}
            />
          </label>
          {fields.map((entry) => {
            const next = category?.fields.find((f) => f.id === entry.field.id && !f.archived)
            const legacy =
              next && (next.type !== entry.field.type || !validFieldValue(next, entry.value))
            return (
              <div className="foot-field-row" key={entry.field.id}>
                <FieldInput entry={entry} setValue={(value) => updateField({ ...entry, value })} />
                <Button size="sm" variant="ghost" onClick={() => setField(entry.field)}>
                  定义
                </Button>
                {legacy && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      updateField({
                        field: next,
                        value: validFieldValue(next, entry.value) ? entry.value : '',
                        previous: [
                          ...(entry.previous ?? []),
                          ...(entry.value ? [entry.value] : []),
                        ],
                      })
                    }}
                  >
                    迁移并保留原值
                  </Button>
                )}
                {entry.previous?.length ? (
                  <details>
                    <summary>原值</summary>
                    {entry.previous.map((value, index) => (
                      <p key={index}>{value}</p>
                    ))}
                  </details>
                ) : null}
              </div>
            )
          })}
        </section>
        <section className="journal-form">
          <div className="journal-tools">
            <h3>我的评价</h3>
            <Button size="sm" variant="ghost" onClick={() => setReviewPreview(!reviewPreview)}>
              {reviewPreview ? '编辑 Markdown' : '阅读预览'}
            </Button>
          </div>
          {reviewPreview ? (
            <EchoMarkdown body={item.review} />
          ) : (
            <textarea
              rows={4}
              className="echo-content"
              value={item.review}
              aria-label="Markdown 评价"
              onChange={(e) => {
                const review = e.target.value
                onChange((old) => ({ ...old, review }))
              }}
            />
          )}
        </section>
        <section className="journal-form">
          <div className="journal-tools">
            <h3>经历记录</h3>
            <Button
              size="sm"
              onClick={() => {
                setError('')
                setExperience(newExperience())
              }}
            >
              <Plus />
              新增一次经历
            </Button>
          </div>
          {item.experiences.length === 0 && <p className="journal-muted">尚无实际经历。</p>}
          <ol className="foot-experiences">
            {[...item.experiences]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((entry) => (
                <li key={entry.id} data-experience={entry.id} tabIndex={-1}>
                  <div className="journal-tools">
                    <strong>{entry.date || '日期未知'}</strong>
                    <Button size="sm" variant="ghost" onClick={() => setExperience(entry)}>
                      编辑
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setAddLink(entry.id)}>
                      关联
                    </Button>
                  </div>
                  {entry.notes && <EchoMarkdown body={entry.notes} />}
                  {entry.image && (
                    <button
                      type="button"
                      className="foot-thumb"
                      onClick={() => setCover(entry.image)}
                    >
                      <Cover root={journal.root} reference={entry.image} name={item.name} />
                    </button>
                  )}
                  <LinkRows
                    links={entry.links}
                    remove={(id) =>
                      changeExperience(entry.id, (e) => ({
                        ...e,
                        links: e.links.filter((l) => l.id !== id),
                      }))
                    }
                  />
                </li>
              ))}
          </ol>
        </section>
        <section className="journal-form">
          <div className="journal-tools">
            <h3>相关内容</h3>
            <Button size="sm" variant="ghost" onClick={() => setAddLink('item')}>
              添加关联
            </Button>
          </div>
          <LinkRows
            links={item.links}
            remove={(id) =>
              onChange((old) => ({ ...old, links: old.links.filter((l) => l.id !== id) }))
            }
          />
        </section>
      </div>
      {menu && (
        <ActionMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          {item.cover && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onChange((old) => ({ ...old, cover: '' }))
                setMenu(null)
              }}
            >
              移除封面
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null)
              if (
                window.confirm(
                  `删除「${item.name}」及其 ${item.experiences.length} 次经历？相关日记、灵感和节点会保留。`,
                )
              )
                remove()
            }}
          >
            删除足迹…
          </button>
        </ActionMenu>
      )}
      {experience && (
        <Dialog
          open
          onOpenChange={(open) => !open && !importing && setExperience(null)}
          title="经历记录"
          description="填写年、年月或具体日期。留空保存为日期未知。"
          footer={
            <>
              {item.experiences.some((e) => e.id === experience.id) && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    if (window.confirm('删除这次经历？')) {
                      onChange((old) => ({
                        ...old,
                        experiences: old.experiences.filter((e) => e.id !== experience.id),
                      }))
                      setExperience(null)
                    }
                  }}
                >
                  删除经历
                </Button>
              )}
              <Button
                disabled={importing || !validExperienceDate(experience.date)}
                onClick={() => {
                  onChange((old) => ({
                    ...old,
                    phase: old.phase === 'planned' ? 'done' : old.phase,
                    experiences: old.experiences.some((e) => e.id === experience.id)
                      ? old.experiences.map((e) => (e.id === experience.id ? experience : e))
                      : [...old.experiences, experience],
                  }))
                  setExperience(null)
                }}
              >
                保存经历
              </Button>
            </>
          }
        >
          <div className="journal-form">
            <label>
              经历日期
              <input
                value={experience.date}
                placeholder="YYYY / YYYY-MM / YYYY-MM-DD"
                onChange={(e) => setExperience({ ...experience, date: e.target.value.trim() })}
              />
            </label>
            {!validExperienceDate(experience.date) && (
              <p role="alert">日期无效，请核对月、日和闰年。</p>
            )}
            <label>
              备注
              <textarea
                className="echo-content"
                rows={4}
                value={experience.notes}
                onChange={(e) => setExperience({ ...experience, notes: e.target.value })}
              />
            </label>
            <label>
              图片
              <input
                type="file"
                disabled={importing}
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void image(file, experience.id)
                }}
              />
            </label>
            {experience.image && (
              <div className="journal-tools">
                <span>已添加图片</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setExperience({ ...experience, image: '' })}
                >
                  移除
                </Button>
              </div>
            )}
            {error && <p role="alert">{error}</p>}
          </div>
        </Dialog>
      )}
      {field && (
        <FieldDialog
          field={field}
          impact={fields.some((f) => f.field.id === field.id && f.value) ? 1 : 0}
          onClose={() => setField(null)}
          onSave={(next) => {
            const old = fields.find((v) => v.field.id === next.id)
            if (old && !validFieldValue(next, old.value))
              updateField({
                field: next,
                value: '',
                previous: [...(old.previous ?? []), old.value],
              })
            else updateField({ ...old, field: next, value: old?.value ?? '' })
            setField(null)
          }}
        />
      )}
      {addLink && (
        <LinkPicker
          close={() => setAddLink(null)}
          save={(link) => {
            if (addLink === 'item') onChange((old) => ({ ...old, links: [...old.links, link] }))
            else changeExperience(addLink, (e) => ({ ...e, links: [...e.links, link] }))
            setAddLink(null)
          }}
        />
      )}
      {lookup && category?.provider && (
        <FootprintLookup
          provider={category.provider}
          name={item.name}
          root={journal.root}
          hasCover={!!item.cover}
          existing={item.source}
          close={() => setLookup(false)}
          apply={(selection) => {
            const next = selection.name
            if (next) setName(next)
            onChange((old) => ({
              ...old,
              name: next || old.name,
              source: selection.citation,
              cover: selection.cover ?? old.cover,
            }))
            setLookup(false)
          }}
        />
      )}
      {cover && (
        <Dialog
          open
          onOpenChange={(open) => !open && setCover(null)}
          title="足迹图片"
          description={item.name}
          footer={
            <Button variant="outline" onClick={() => setCover(null)}>
              <X />
              关闭
            </Button>
          }
        >
          <Cover root={journal.root} name={item.name} reference={cover} full />
        </Dialog>
      )}
    </aside>
  )
}
function FieldInput({ entry, setValue }: { entry: FieldValue; setValue: (value: string) => void }) {
  const { field, value } = entry
  return (
    <label>
      {field.name}
      {field.archived ? '（已归档）' : ''}
      {field.type === '单选' || field.type === '多选' ? (
        <select
          multiple={field.type === '多选'}
          value={field.type === '多选' ? value.split('\n') : value}
          onChange={(e) =>
            setValue(
              field.type === '多选'
                ? [...e.target.selectedOptions].map((option) => option.value).join('\n')
                : e.target.value,
            )
          }
        >
          {field.type === '单选' && <option value="">未填</option>}
          {[...new Set([...field.options, ...value.split('\n').filter(Boolean)])].map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      ) : field.type === '布尔' ? (
        <select value={value} onChange={(e) => setValue(e.target.value)}>
          <option value="">未填</option>
          <option value="true">是</option>
          <option value="false">否</option>
        </select>
      ) : (
        <input
          type={
            field.type === '数值' || field.type === '评分'
              ? 'number'
              : field.type === '颜色'
                ? 'color'
                : 'text'
          }
          value={field.type === '颜色' ? value || '#64748b' : value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={!!value && !validFieldValue(field, value)}
        />
      )}
    </label>
  )
}
