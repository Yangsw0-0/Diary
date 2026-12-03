import { useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { SparkDefinition, SparkPropertyType } from '@/domain/Spark'
import { sparkTypes } from '@/domain/Spark'
import type { SparkSession } from '@/application/SparkSession'
import { Dialog } from '@/components/ui/dialog'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input, NativeSelect, Switch, Field, FieldGroup } from '@/components/ui/form-controls'
export const typeNames = { text: '文本', date: '日期', list: '列表', color: '颜色' } as const
export function SparkDefinitionDialog({
  definition,
  session,
  onClose,
}: {
  definition: SparkDefinition | null
  session: SparkSession
  onClose: () => void
}) {
  const [id, setId] = useState(definition?.id ?? null),
    [name, setName] = useState(definition?.name ?? ''),
    [type, setType] = useState<SparkPropertyType>(definition?.type ?? 'text'),
    [options, setOptions] = useState<string[]>([...(definition?.options ?? [])]),
    [include, setInclude] = useState(
      definition
        ? session.getSnapshot().document.defaultDefinitionIds.includes(definition.id)
        : true,
    ),
    [candidate, setCandidate] = useState(''),
    [color, setColor] = useState('#a7c9ea'),
    [error, setError] = useState(''),
    [saving, setSaving] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null),
    composing = useRef(false),
    expected = useRef(JSON.stringify({ definition, includeDefault: include }))
  const apply = async () => {
    if (saving) return
    if (composing.current) {
      setError('请先完成输入法选词')
      return
    }
    if (!name.trim()) {
      setError('请填写属性名称')
      nameRef.current?.focus()
      return
    }
    setSaving(true)
    setError('')
    try {
      if (
        id &&
        JSON.stringify({
          definition: session.getSnapshot().document.definitions.find((d) => d.id === id),
          includeDefault: session.getSnapshot().document.defaultDefinitionIds.includes(id),
        }) !== expected.current
      )
        throw Error('这个属性已在其他位置更改，请取消并重新打开后再编辑')
      const next = session.configureDefinition(id, { name, type, options }, include)
      setId(next)
      expected.current = JSON.stringify({
        definition: session.getSnapshot().document.definitions.find((d) => d.id === next),
        includeDefault: session.getSnapshot().document.defaultDefinitionIds.includes(next),
      })
      if (await session.flush()) onClose()
      else setError(session.getSnapshot().error ?? '未能保存，更改已保留，请重试')
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法应用更改')
      nameRef.current?.focus()
    } finally {
      setSaving(false)
    }
  }
  const add = () => {
    const value = (type === 'color' ? color : candidate).trim()
    if (!value) {
      setError('请输入候选项')
      return
    }
    if (
      options.some((x) => x.normalize('NFC').toLowerCase() === value.normalize('NFC').toLowerCase())
    ) {
      setError('这个候选项已存在')
      return
    }
    if (options.length >= 100) {
      setError('最多100个候选项')
      return
    }
    if (type === 'color' && !/^#[\da-f]{6}$/i.test(value)) {
      setError('请输入完整的 #RRGGBB 色值')
      return
    }
    setOptions([...options, value])
    setCandidate('')
    setError('')
  }
  return (
    <Dialog
      open
      initialFocus={nameRef}
      onOpenChange={(open) => {
        if (!open && !saving) onClose()
      }}
      title={definition ? '编辑属性' : '新增属性'}
      description="在这里设置名称和填写方式。点击应用后保存；取消不会应用尚未提交的编辑。"
      footer={
        <>
          <Button variant="outline" disabled={saving} onClick={onClose}>
            取消
          </Button>
          <Button disabled={saving} type="submit" form="spark-definition-form">
            {saving ? '正在保存…' : '应用更改'}
          </Button>
        </>
      }
    >
      <form
        id="spark-definition-form"
        onSubmit={(e) => {
          e.preventDefault()
          void apply()
        }}
      >
        <fieldset
          disabled={saving}
          onCompositionStartCapture={() => {
            composing.current = true
          }}
          onCompositionEndCapture={() => {
            composing.current = false
          }}
        >
          <FieldGroup>
            <Field
              label="属性名称"
              htmlFor="definition-name"
              invalid={!!error && (!name.trim() || error.includes('名称'))}
            >
              <Input
                ref={nameRef}
                id="definition-name"
                aria-label="属性名称"
                maxLength={40}
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={!!error && (!name.trim() || error.includes('名称'))}
              />
            </Field>
            <Field label="填写方式" htmlFor="definition-type">
              <NativeSelect
                id="definition-type"
                aria-label="属性类型"
                value={type}
                onChange={(e) => {
                  setType(e.target.value as SparkPropertyType)
                  setOptions([])
                  setError('')
                }}
              >
                {sparkTypes.map((t) => (
                  <option key={t} value={t}>
                    {typeNames[t]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {definition && type !== definition.type && (
              <Alert>
                已有便签的原值会保留。不适合新类型的值会提示你处理，可保留为文本。更改填写方式会重置本页候选项。
              </Alert>
            )}
            {(type === 'list' || type === 'color') && (
              <Field
                label={type === 'list' ? '候选项' : '可选颜色'}
                description={
                  type === 'color'
                    ? '留空时，便签中可以自由选色。背景颜色在个性化中单独设置。'
                    : '在便签中从这些候选项里选择。'
                }
              >
                <div className="property-options">
                  {options.map((value, i) => (
                    <div key={i} className="property-option">
                      {type === 'color' && (
                        <Input
                          type="color"
                          aria-label={`候选颜色 ${i + 1}`}
                          value={/^#[\da-f]{6}$/i.test(value) ? value : '#808080'}
                          onChange={(e) =>
                            setOptions(options.map((x, j) => (i === j ? e.target.value : x)))
                          }
                        />
                      )}
                      <Input
                        aria-label={`候选项 ${i + 1}`}
                        value={value}
                        maxLength={500}
                        spellCheck={false}
                        onChange={(e) =>
                          setOptions(options.map((x, j) => (i === j ? e.target.value : x)))
                        }
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`删除候选项 ${i + 1}`}
                        onClick={() => setOptions(options.filter((_, j) => i !== j))}
                      >
                        <X aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
                <div className="property-option-add">
                  {type === 'color' ? (
                    <>
                      <Input
                        type="color"
                        aria-label="新增候选颜色"
                        value={/^#[\da-f]{6}$/i.test(color) ? color : '#808080'}
                        onChange={(e) => setColor(e.target.value)}
                      />
                      <Input
                        aria-label="精确色值"
                        value={color}
                        onChange={(e) => setColor(e.target.value)}
                        maxLength={7}
                        spellCheck={false}
                      />
                    </>
                  ) : (
                    <Input
                      aria-label="新候选项"
                      value={candidate}
                      placeholder="例如：阅读…"
                      maxLength={500}
                      onChange={(e) => setCandidate(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault()
                          add()
                        }
                      }}
                    />
                  )}
                  <Button type="button" variant="outline" onClick={add}>
                    <Plus aria-hidden="true" />
                    添加
                  </Button>
                </div>
              </Field>
            )}
            <label className="property-default">
              <span>
                新便签默认包含<span className="ui-description">只继承属性，不复制填写的值。</span>
              </span>
              <Switch aria-label="新便签默认包含" checked={include} onCheckedChange={setInclude} />
            </label>
            {error && <Alert variant="error">{error}</Alert>}
          </FieldGroup>
        </fieldset>
      </form>
    </Dialog>
  )
}
